// Geometry only. Neither pixels nor form values are included in comments.
function regionPicker(screen,choose){
  let layer,start,pointed,pinClick
  function stop(){
    pointed=null;layer?.remove();layer=null;start=null;pinClick=null
  }
  function begin(dismiss){
    stop()
    layer=document.createElement('div')
    layer.className='j-picker'
    if(dismiss)layer.classList.add('continuation')
    screen.append(layer)
    const outline=document.createElement('div')
    outline.className='j-outline'
    function show(outline,x,y,w,h){
      const b=screen.getBoundingClientRect()
      Object.assign(outline.style,{left:x/b.width*100+'%',top:y/b.height*100+'%',width:w/b.width*100+'%',height:h/b.height*100+'%'})
    }
    const point=e=>{
      const b=screen.getBoundingClientRect()
      return [Math.max(0,Math.min(b.width,e.clientX-b.left)),Math.max(0,Math.min(b.height,e.clientY-b.top))]
    }
    function rect(e){
      const [x,y]=point(e),[a,b]=start
      return [Math.min(x,a),Math.min(y,b),Math.abs(x-a),Math.abs(y-b)]
    }
    layer.onpointerdown=e=>{
      if(e.button||!e.isPrimary)return
      e.preventDefault()
      pointed=null;start=point(e);layer.setPointerCapture(e.pointerId)
      layer.append(outline)
    }
    layer.onpointermove=e=>{
      if(!e.isPrimary)return
      if(!start){
        const node=document.elementsFromPoint(e.clientX,e.clientY).find(n=>n.dataset.mark&&screen.contains(n))
        pointed=node
        return
      }
      const [x,y,w,h]=rect(e)
      show(outline,x,y,w,h)
    }
    layer.onpointerleave=()=>{pointed=null}
    layer.onpointercancel=()=>{start=null;pinClick=null;outline.remove()}
    layer.onpointerup=e=>{
      if(!start||!e.isPrimary)return
      const b=screen.getBoundingClientRect()
      let [x,y,w,h]=rect(e)
      const click=w<5&&h<5
      if(click&&pinClick){
        const open=pinClick
        start=null;pinClick=null;outline.remove()
        open()
        return
      }
      if(click&&dismiss){stop();dismiss();return}
      if(click){x=start[0];y=start[1];w=h=0}
      const scale=(n,d)=>Math.min(10000,Math.max(0,Math.round(n/d*10000)))
      let spot,offset
      const targets=[]
      for(const node of screen.querySelectorAll('[data-mark]')){
        const r=node.getBoundingClientRect()
        const clip=node.closest('.j-scroll')?.getBoundingClientRect()??b
        const l=Math.max(r.left,clip.left)-b.left,t=Math.max(r.top,clip.top)-b.top
        const width=Math.min(r.right,clip.right)-b.left-l,height=Math.min(r.bottom,clip.bottom)-b.top-t
        if(width<=0||height<=0||x+w<l||y+h<t||x>l+width||y>t+height)continue
        if(!targets.includes(node.dataset.mark))targets.push(node.dataset.mark)
        if(click){
          spot=node.dataset.spot
          if(spot)offset=[scale(x+b.left-r.left,r.width),scale(y+b.top-r.top,r.height)]
          break
        }
      }
      const left=Math.min(9999,scale(x,b.width)),top=Math.min(9999,scale(y,b.height))
      const box=[left,top,Math.max(1,scale(x+w,b.width)-left),Math.max(1,scale(y+h,b.height)-top)]
      stop()
      choose({box,size:[Math.round(b.width),Math.round(b.height)],targets:targets.slice(0,16),...(click?{point:true}:{}),...(spot?{spot,offset}:{})})
    }
  }
  // While annotating, a pin should still open on click but must not swallow a drag.
  function fromPin(e,open){
    if(!layer||start||e.button||!e.isPrimary)return
    pinClick=open
    layer.onpointerdown(e)
  }
  return {stop,begin,fromPin,pointed:()=>pointed,dragging:()=>!!start}
}
function paintRegion(screen,region,label){
  const [x,y,w,h]=region.box.map(v=>v/100+'%')
  const mark=document.createElement('div')
  mark.className='j-outline j-mark'+(region.point?' is-point':'')
  Object.assign(mark.style,{left:x,top:y,width:w,height:h})
  const tag=document.createElement('span')
  tag.textContent=label
  if(region.box[1]<600)tag.style.top='0'
  if(label)mark.append(tag)
  screen.append(mark)
  return mark
}
// One user gesture opens a continuous stream. Only short transient chunks reach
// the existing ASR endpoint, sequentially, so recognition cannot reorder speech.
function narrateFlow(send,update,onSegment){
  const abort=new AbortController(),rate=16000
  let live,streamFailed=false
  let active=true,stream,context,processor,engine,restart,localEnd
  let samples=[],length=0,quiet=0,frames=0,queued=0,completed=0,lost=0
  let status='正在准备麦克风…',chain=Promise.resolve()
  const parts=[],started=performance.now()
  let last='',partial='',unavailable=false
  const renew=()=>send?.renew?.().catch(()=>{})
  renew()
  const heartbeat=setInterval(renew,60000)
  const clock=sec=>Math.floor(sec/60)+':'+String(Math.floor(sec%60)).padStart(2,'0')
  function segment(index,from){
    if(!abort.signal.aborted&&parts[index])onSegment?.(parts[index],Math.round(from*1000))
    show()
  }
  function show(){
    if(!abort.signal.aborted)update(status+(completed?' · 已转写 '+completed+' 段':'')+(lost?' · '+lost+' 段待补':''),last,unavailable,partial)
  }
  function release(){
    clearTimeout(restart)
    stream?.getTracks().forEach(t=>t.stop())
    processor?.disconnect()
    if(context&&context.state!=='closed')context.close().catch(()=>{})
  }
  function flush(){
    if(!length)return
    const from=(frames-length)/rate,until=frames/rate
    const audio=new Int16Array(length)
    let offset=0
    for(const v of samples){audio.set(v,offset);offset+=v.length}
    samples=[];length=quiet=0
    if(!audio.some(v=>Math.abs(v)>16))return
    const index=parts.push('')-1
    if(queued>=8||audio.length<3200){
      lost++;parts[index]='【待补 '+clock(from)+'–'+clock(until)+'】';segment(index,from);return
    }
    queued++
    chain=chain.then(async()=>{
      if(abort.signal.aborted)return
      try{
        const signal=AbortSignal.any([abort.signal,AbortSignal.timeout(22000)])
        const text=await send.speech(audio,signal)
        if(!text?.trim())throw Error()
        parts[index]=text.trim()
        last=parts[index].slice(-56)
        completed++
      }catch{
        if(!abort.signal.aborted){
          parts[index]='【待补 '+clock(from)+'–'+clock(until)+'】'
          lost++
        }
      }finally{queued--;segment(index,from)}
    })
  }
  function collect(e){
    if(!active)return
    const floats=e.inputBuffer.getChannelData(0)
    const data=Int16Array.from(floats,t=>Math.round(Math.min(1,Math.max(-1,t))*32767))
    if(live){live.send(data);return}
    length+=data.length;frames+=data.length;samples.push(data)
    quiet=data.some(t=>Math.abs(t)>300)?0:quiet+data.length
    // Flush at a phrase break. Keep the stream open while the Hub transcribes.
    if(length>=rate*15||length>=rate*5&&quiet>=rate*.35)flush()
  }
  async function start(){
    show()
    try{
      if(window.isSecureContext===false)throw Error('insecure')
      const connect=send?.stream
      if(connect||send?.speech){
        context=new AudioContext({sampleRate:rate})
        await context.resume()
        if(!active)return
        const source=await navigator.mediaDevices.getUserMedia({audio:{channelCount:1}})
        if(!active){source.getTracks().forEach(t=>t.stop());return}
        stream=source
        if(connect)live=connect((text,ms)=>{
          if(abort.signal.aborted)return
          parts.push(text);completed++;last=text.slice(-56);onSegment?.(text,ms);show()
        },draft=>{partial=draft;last=draft||parts.at(-1)?.slice(-56)||'';show()},()=>{
          streamFailed=true;partial='';release();lost++
          status='语音识别中断，请检查个人 ASR Key 和服务连接。';show()
        })
        stream.getAudioTracks()[0].onended=()=>{
          if(active){live?.cancel();flush();release();status='麦克风已断开，操作仍在记录';show()}
        }
        processor=context.createScriptProcessor(2048,1,1)
        processor.onaudioprocess=collect
        context.createMediaStreamSource(stream).connect(processor)
        processor.connect(context.destination)
      }else{
        const Speech=window.SpeechRecognition??window.webkitSpeechRecognition
        if(!Speech||!('processLocally' in Speech.prototype)||!Speech.available||
          await Speech.available({langs:['zh-CN'],processLocally:true})!=='available')throw Error()
        if(!active)return
        engine=new Speech()
        engine.lang='zh-CN';engine.processLocally=true;engine.continuous=true
        engine.onresult=e=>{
          if(abort.signal.aborted)return
          for(let i=e.resultIndex;i<e.results.length;i++)if(e.results[i].isFinal){
            parts.push(e.results[i][0].transcript.trim());completed++
            last=parts.at(-1).slice(-56)
            segment(parts.length-1,(performance.now()-started)/1000)
          }
          show()
        }
        engine.onerror=e=>{
          if(e.error!=='no-speech'){engine=null;status='本地转写中断，操作仍在记录';show()}
        }
        engine.onend=()=>{
          localEnd?.()
          if(active&&engine)restart=setTimeout(()=>{
            try{engine.start()}catch{status='本地转写中断，操作仍在记录';show()}
          },200)
        }
        engine.start()
      }
      status='正在听';show()
    }catch(error){
      live?.cancel();release();unavailable=true
      const reason=window.isSecureContext===false?'请通过 HTTPS 打开巡检台以使用麦克风':
        error.name==='NotAllowedError'?'请在浏览器中允许麦克风权限':
        error.name==='NotFoundError'?'未检测到麦克风':
        error.name==='NotReadableError'?'无法读取麦克风，请检查设备占用':'语音识别不可用，请检查识别配置'
      status=reason+'。仍可记录操作，结束后补文字。';show()
    }
  }
  start()
  return {
    cancel(){
      clearInterval(heartbeat);active=false;abort.abort();live?.cancel();release();engine?.abort();localEnd?.()
      samples=[];parts.length=0
    },
    async stop(){
      clearInterval(heartbeat);renew()
      active=false
      release()
      if(engine){
        await new Promise(resolve=>{
          const timer=setTimeout(resolve,2000)
          localEnd=()=>{clearTimeout(timer);resolve()}
          try{engine.stop()}catch{localEnd()}
        })
        engine?.abort()
      }
      if(abort.signal.aborted)return
      flush()
      status='正在整理转写';show()
      if(live)await live.finish()
      await chain
      if(!abort.signal.aborted)return {text:parts.filter(Boolean).join(live?'':' '),lost,streamFailed}
    }
  }
}
