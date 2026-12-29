// Run in a disposable offline container, without credentials or other submissions.
// node tests.mjs ./pagination.mjs (Node 22+). One mock per process. No network server.
import assert from 'node:assert/strict'
import {spawnSync} from 'node:child_process'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
const a='https://example.invalid/items?page=1', b='https://example.invalid/items?after=a%2Bb&limit=2', c='https://example.invalid/items?since=42'
const page=(url,arr,link)=>[url,200,arr,link?{link}:{}]
const next=url=>'<'+url+'>; rel="next"'
const one=page(a,[1]), first=page(a,[1],next(b)), last=page(b,[2],'<'+a+'>; rel="prev"')
const err=(status=429,h={},message='secondary rate limit',url=a)=>[url,status,{message},h]
const retry=err(429,{'Retry-After':'3','X-RateLimit-Remaining':'0','X-RateLimit-Reset':'1010'})
const tests=[
 ['single',[one],[],[1]],
 ['empty',[page(a,[])],[],[]],
 ['cursor no last',[first,last],[],[1,2]],
 ['empty middle',[first,page(b,[],next(c)),page(c,[2,3])],[],[1,2,3]],
 ['relations',[page(a,[1],'<'+c+'>; rel="last", '+next(b)),page(b,[2],next(c)),page(c,[3])],[],[1,2,3]],
 ['retry precedence',[retry,one],[3000],[1]],
 ['primary',[err(403,{'X-RateLimit-Remaining':'0','X-RateLimit-Reset':'1007'},'limit'),one],[7000],[1]],
 ['past reset',[err(429,{'X-RateLimit-Remaining':'0','X-RateLimit-Reset':'990'},'limit'),one],[0],[1]],
 ['secondary',[err(403,{},'SECONDARY RATE LIMIT'),err(),one],[60000,120000],[1]],
 ['retry exhaustion',[err(),err(),err()],[60000,120000],null],
 ['ordinary 403',[err(403,{},'Forbidden')],[],null],
 ['ordinary 429',[err(429,{},'other')],[],null],
 ['server error',[first,err(500,{},'error',b)],[],null],
 ['per page reset',[err(),err(),first,err(403,{},'secondary rate limit',b),last],[60000,120000,60000],[1,2]]
]
const [file='./pagination.mjs',i]=process.argv.slice(2)
if(i===undefined){
 let passed=0
 for(const [k,[name]] of tests.entries()){
  const p=spawnSync(process.execPath,[fileURLToPath(import.meta.url),resolve(file),String(k)],{encoding:'utf8',timeout:5000,killSignal:'SIGKILL'})
  const ok=p.status===0&&p.stdout.trimEnd().endsWith('CASE_OK')
  passed+=Number(ok)
  console.log(JSON.stringify({name,ok,why:ok?'':String(p.error||p.stderr||'no result').slice(0,350)}))
 }
 console.log(JSON.stringify({passed,total:tests.length}));process.exitCode=+(passed!==tests.length)
}else{
 const [,steps,waits,want]=tests[i];let t=1000000;const calls=[],delays=[],events=[]
 const fake=async input=>{
  const url=input instanceof Request?input.url:String(input)
  calls.push(url);events.push(url)
  const [,status,data,headers]=steps[calls.length-1]
  return Response.json(data,{status,headers})
 }
 const sleep=async ms=>{delays.push(ms);events.push(ms);t+=ms}
 globalThis.fetch=()=>{calls.push('unexpected');throw Error('use injected fetch')}
 const {fetchAll}=await import(pathToFileURL(file).href)
 const p=fetchAll(a,fake,sleep,()=>t)
 assert.equal(typeof p?.then,'function')
 if(want===null)await assert.rejects(p)
 else assert.deepEqual(await p,want)
 const expected=[];let j=0
 for(const [k,[u,status]] of steps.entries()){
  expected.push(u)
  if(status>=400&&k<steps.length-1)expected.push(waits[j++])
 }
 // No actual sleep is necessary for zero delay.
 assert.deepEqual(events.filter(x=>x!==0),expected.filter(x=>x!==0))
 assert.deepEqual(calls,steps.map(s=>s[0]))
 console.log('CASE_OK')
}
