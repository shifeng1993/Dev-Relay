// ws 8.23.1 (MIT, vendor/ws/LICENSE). No client-selected upstreams.
import WebSocket from './vendor/ws/index.cjs'
import { randomUUID } from 'node:crypto'
import { gzipSync, gunzipSync } from 'node:zlib'
import { check, hash, secret, root } from './common.mjs'
import { accounts, session } from './accounts.mjs'
import { credentialPublicKey, protectCredential, readCredential } from './background.mjs'

const endpoint = new URL(
  process.env.PATROL_ASR_STREAM_URL || 'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async',
)
check(
  (endpoint.protocol === 'wss:' || (endpoint.protocol === 'ws:' && endpoint.hostname === '127.0.0.1')) &&
    !endpoint.username &&
    !endpoint.password &&
    !endpoint.search &&
    !endpoint.hash,
  'asr_endpoint',
)
const resource = 'volc.seedasr.sauc.duration'
const destination = hash(['stream-asr', endpoint.href, resource])
const binding = (id) => hash(['stream-asr', id])
const known = (db, id) =>
  db.prepare('SELECT destination,generation FROM personal_asr WHERE staff=?').get(id)
export const configured = (db, id) => known(db, id)?.destination === destination
export function asrSettings(db, id, data) {
  const keys = Object.keys(data)
  if (keys.length) {
    check(keys.length === 1, 'asr_settings')
    if (data.remove === true) db.prepare('DELETE FROM personal_asr WHERE staff=?').run(id)
    else {
      check(data.sealed && data.sealed.cipher?.length <= 3200, 'asr_settings')
      const { nonce, encrypted } = protectCredential(db, binding(id), destination, data.sealed)
      db.prepare('INSERT OR REPLACE INTO personal_asr VALUES (?,?,?,?,?)').run(
        id,
        destination,
        secret(),
        nonce,
        encrypted,
      )
    }
  }
  return {
    configured: configured(db, id),
    host: endpoint.host,
    destination,
    binding: binding(id),
    publicKey: credentialPublicKey(),
  }
}

// Doubao V3 bidirectional ASR. Positive sequence for normal packets, negative for EOS.
function packet(seq, bytes, config = false) {
  const header = Buffer.alloc(12)
  header.set([0x11, config ? 0x11 : seq < 0 ? 0x23 : 0x21, config ? 0x11 : 0x01, 0])
  header.writeInt32BE(seq, 4)
  const data = gzipSync(bytes)
  header.writeUInt32BE(data.length, 8)
  return Buffer.concat([header, data])
}
function unpack(data) {
  check(data[1] >> 4 === 9, 'asr_response')
  const flags = data[1] & 15
  const offset = (data[0] & 15) * 4 + (flags & 1 ? 4 : 0) + (flags & 4 ? 4 : 0)
  const body = data.subarray(offset + 4)
  check(data.readUInt32BE(offset) === body.length, 'asr_response')
  const value = JSON.parse((data[2] & 15) === 1 ? gunzipSync(body, { maxOutputLength: 2097152 }) : body)
  const result = Array.isArray(value.result) ? value.result[0] : value.result
  return { result, final: !!(flags & 2) }
}
export function attachAsr(server, edge, browserToken, checkWalk) {
  const hub = new WebSocket.WebSocketServer({ noServer: true, perMessageDeflate: false, maxPayload: 16384 })
  const active = new Map()
  server.on('upgrade', (req, socket, head) => {
    try {
      check(
        req.url === '/identity/asr-stream' &&
          edge.accepts(req) &&
          req.headers.origin === edge.origin,
        'forbidden',
      )
      const token = browserToken(req)
      const auth = () =>
        accounts(root, (db) => {
          const id = session(db, token, { op: 'whoami' }, 'web').employeeNo
          const row = known(db, id)
          check(row?.destination === destination, 'asr_settings')
          return { id, generation: row.generation }
        })
      const { id, generation } = auth()
      check(!active.has(id) && active.size < 64, 'speech_busy')
      hub.handleUpgrade(req, socket, head, (client) => {
        active.set(id, client)
        let upstream,
          walk,
          timeout,
          ended = false,
          seq = 1,
          index = 0,
          ready = false,
          opening = [],
          size = 0
        function verify() {
          check(auth().generation === generation, 'asr_changed')
          if (walk) checkWalk(walk, id)
        }
        function close() {
          clearTimeout(timeout)
          clearInterval(timer)
          if (active.get(id) === client) active.delete(id)
          upstream?.terminate()
          if (client.readyState === 1) client.close(1011)
        }
        const timer = setInterval(() => {
          try {
            verify()
          } catch {
            close()
          }
        }, 4000)
        function deadline() {
          clearTimeout(timeout)
          timeout = setTimeout(close, 15000)
        }
        deadline()
        client.on('error', close)
        client.on('close', close)
        function send(bytes) {
          if (ready) {
            check(upstream.bufferedAmount < 512000, 'asr_slow')
            upstream.send(bytes)
          } else {
            size += bytes.length
            check(size <= 320000, 'asr_slow')
            opening.push(bytes)
          }
        }
        client.on('message', (bytes, binary) => {
          try {
            check(client.readyState === 1 && !ended, 'asr_closed')
            deadline()
            if (!upstream) {
              check(!binary, 'asr_init')
              const init = JSON.parse(bytes)
              check(init.session === hash(['recent', token]).slice(0, 20), 'login_required')
              walk = init.walk
              verify()
              const key = accounts(root, (db) =>
                readCredential(
                  db.prepare('SELECT * FROM personal_asr WHERE staff=?').get(id),
                  binding(id),
                  destination,
                ),
              )
              upstream = new WebSocket(endpoint.href, {
                handshakeTimeout: 8000,
                maxPayload: 2097152,
                perMessageDeflate: false,
                headers: {
                  'X-Api-Key': key,
                  'X-Api-Resource-Id': resource,
                  'X-Api-Request-Id': randomUUID(),
                  'X-Api-Connect-Id': randomUUID(),
                },
              })
              upstream.on('error', close)
              upstream.on('close', close)
              upstream.on('open', () => {
                if (client.readyState !== 1) return close()
                upstream.send(
                  packet(
                    1,
                    JSON.stringify({
                      user: { uid: randomUUID() },
                      audio: { format: 'pcm', codec: 'raw', rate: 16000, bits: 16, channel: 1 },
                      request: {
                        model_name: 'bigmodel',
                        enable_itn: true,
                        enable_punc: true,
                        show_utterances: true,
                        result_type: 'full',
                      },
                    }),
                    true,
                  ),
                )
                for (const part of opening) upstream.send(part)
                opening = []
                ready = true
              })
              upstream.on('message', (data) => {
                try {
                  const { result, final } = unpack(data)
                  const sentences = result?.utterances ?? []
                  const items = []
                  while (sentences[index] && (sentences[index].definite || final)) {
                    const { text, start_time } = sentences[index++]
                    if (typeof text === 'string' && text.trim())
                      items.push({ text, ms: Number(start_time) || 0 })
                  }
                  if (final && !index && result?.text) items.push({ text: result.text, ms: 0 })
                  const partial = sentences.length
                    ? sentences
                        .slice(index)
                        .map((s) => s.text)
                        .join('')
                    : result?.text
                  if (final) {
                    check(ended, 'asr_interrupted')
                    verify()
                  }
                  client.send(JSON.stringify({ items, partial: partial?.slice(-100), final }))
                  if (final) client.close(1000)
                } catch {
                  close()
                }
              })
              return
            }
            if (!binary) {
              check(bytes.toString() === 'end', 'asr_protocol')
              ended = true
              seq++
              send(packet(-seq, Buffer.alloc(0)))
            } else {
              check(bytes.length > 0 && bytes.length % 2 === 0, 'asr_audio')
              send(packet(++seq, bytes))
            }
          } catch {
            close()
          }
        })
      })
    } catch {
      socket.destroy()
    }
  })
  return () => {
    for (const client of hub.clients) client.terminate()
    hub.close()
  }
}
