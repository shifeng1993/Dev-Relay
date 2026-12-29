import {createRequire} from 'node:module'

// Check the actual build as some distributions omit the SQLite module.
export function checkRuntime(){
  const [major,minor]=process.versions.node.split('.').map(Number)
  if(major<22||(major===22&&minor<13)||(major===23&&minor<4)){
    console.error('STOP · node_version · 当前 '+process.version+'。请使用 Node.js 22.13+（22.x）、23.4+（23.x）或 24 以上版本。可用便携版，无需替换系统 Node。')
    process.exit(1)
  }
  try{
    const {DatabaseSync}=createRequire(import.meta.url)('node:sqlite')
    const db=new DatabaseSync(':memory:')
    db.close()
  }catch{
    console.error('STOP · sqlite_unavailable · 当前 '+process.version+' 无法使用内置 node:sqlite。请检查 Node 构建和启动选项，或使用公司提供的完整 Node.js 22.22.0。')
    process.exit(1)
  }
}
