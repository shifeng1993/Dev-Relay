import {readFileSync,writeFileSync,statSync} from 'node:fs'
import {applyKit,parseComponents,canvasSpec} from './studio.mjs'
import {journey} from './journey.mjs'
try{
  const [file,target,source,output]=process.argv.slice(2)
  if(!file||statSync(file).size>1048576)throw Error('use_component_doc_under_1MB')
  const kit=parseComponents(readFileSync(file,'utf8'))
  if(target||source||output){
    if(!source||!output||!target)throw Error('expected_doc_target_input_output')
    const flow=journey({},readFileSync(source,'utf8'))
    const raw=JSON.stringify(applyKit(flow,kit,target))
    if(raw.length>32000)throw Error('field_too_long')
    const checked=canvasSpec(journey({},raw))
    writeFileSync(output,JSON.stringify(checked),{flag:'wx',mode:0o600})
  }
  console.log(JSON.stringify({kit,generated:!!output}))
}catch(e){console.error(e.code??e.message);process.exitCode=1}
