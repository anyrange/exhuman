// A node:test reporter for run.mjs: one JSON line per finished test.
import {relative} from 'node:path'

export default async function* report(source){
  for await(const {type,data} of source){
    if(type!=='test:pass'&&type!=='test:fail')continue
    const file=data.file?relative(process.cwd(),data.file):''
    // node names a file's own entry after its path, which depends on the checkout.
    const name=data.name===data.file||data.name===file?'(file)':data.name
    yield JSON.stringify({file,name,ok:type==='test:pass',skip:data.skip!==undefined||data.todo!==undefined})+'\n'
  }
}
