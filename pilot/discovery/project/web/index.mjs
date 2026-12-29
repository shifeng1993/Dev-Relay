export function selection({page,selected}){
  return page.filter(id=>selected.includes(id))
}
export function download({format,rows}){
  if(format==='JSON')return JSON.stringify(rows)
  const quote=s=>'"'+String(s).replaceAll('"','""')+'"'
  return ['编号,标题',...rows.map(r=>r.id+','+quote(r.title))].join('\n')
}
export function panel(user,storage=globalThis.localStorage){
  const key='inspection.board.'+encodeURIComponent(user)
  return {
    save(value){storage.setItem(key,value)},
    load(){return storage.getItem(key)??'展开'}
  }
}
