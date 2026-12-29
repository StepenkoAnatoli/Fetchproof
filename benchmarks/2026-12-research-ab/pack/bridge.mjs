// Runs only in a runner-created project. Kit paths come from the operator.
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const lib=name=>import(pathToFileURL(resolve(process.env.FP_KIT,'lib',name+'.mjs')))
const [op,arg]=process.argv.slice(2)
if(op==='verify'){
 const {verifyLedger}=await lib('provenance')
 const v=verifyLedger(process.cwd())
 console.log(JSON.stringify({ok:v.present&&v.ok&&v.entries.length>0,entries:v.entries.length,success:v.entries.filter(e=>e.op!=="fail"&&e.raw&&e.bodySha256).length,problems:v.problems}))
}else{
 const a=await lib(process.env.ROUTE==='firecrawl-cli'?'firecrawl':'http-transport')
 if(!['search','fetch'].includes(op))throw Error('operation')
 const result=op==='search'?await a.search(arg,{limit:5}):await a.scrape(arg)
 console.log(JSON.stringify(result))
}
