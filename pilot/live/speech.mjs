// Only a server operator can select a trusted executable. No shell or client path.
// PCM is transient. The adapter reads one mono 16 kHz WAV and returns text only.
import {spawn} from 'node:child_process'
import {isAbsolute} from 'node:path'
import {check} from './core.mjs'
import {clean} from './knowledge.mjs'
const adapter=process.env.PATROL_ASR_ADAPTER
export const speechEnabled=!!adapter&&isAbsolute(adapter)
const busy=new Set()
export async function transcribe(req,key,authorize){
  check(speechEnabled&&req.headers['content-type']==='application/octet-stream','speech_disabled')
  authorize()
  check(busy.size<2&&!busy.has(key),'speech_busy')
  busy.add(key)
  try{
    const chunks=[]
    let size=0
    for await(const chunk of req){
      size+=chunk.length
      check(size<=960000,'too_large')
      chunks.push(chunk)
    }
    check(size>=6400&&size%2===0,'short_audio')
    authorize()
    const wav=Buffer.alloc(44)
    wav.write('RIFF');wav.writeUInt32LE(size+36,4);wav.write('WAVEfmt ',8)
    wav.writeUInt32LE(16,16);wav.writeUInt16LE(1,20);wav.writeUInt16LE(1,22)
    wav.writeUInt32LE(16000,24);wav.writeUInt32LE(32000,28)
    wav.writeUInt16LE(2,32);wav.writeUInt16LE(16,34);wav.write('data',36);wav.writeUInt32LE(size,40)
    const text=await new Promise((resolve,reject)=>{
      const child=spawn(adapter,[],{stdio:['pipe','pipe','ignore'],windowsHide:true,timeout:15000,killSignal:'SIGKILL',
        env:{PATH:process.env.PATH,LANG:'C.UTF-8',PYTHONUTF8:'1'}})
      let result=''
      const fail=()=>reject(Error('speech_failed'))
      child.once('error',fail)
      child.stdin.on('error',fail)
      child.stdout.setEncoding('utf8')
      child.stdout.on('data',s=>{result+=s;if(result.length>1024)child.kill('SIGKILL')})
      child.once('close',code=>code===0?resolve(result.trim()):fail())
      child.stdin.end(Buffer.concat([wav,...chunks]))
    })
    authorize()
    check(clean(text,1,240),'speech_unclear')
    return {text}
  }finally{busy.delete(key)}
}
