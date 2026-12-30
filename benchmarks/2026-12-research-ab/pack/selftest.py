import pilot as p,grade as g, tempfile,subprocess as sp,json
from pathlib import Path
def check(cond):
 if not cond:raise RuntimeError('failed')
def reject(fn):
 try:fn()
 except ValueError:return
 raise RuntimeError('should reject')
check(sum(g.count(t) for t in p.tasks if t.startswith('T'))==50)
check(not p.fresh(b'{"op":"fail","raw":"bad","bodySha256":"abc"}'))
check(p.fresh(b'{"raw":"a","bodySha256":"abc"}'))
v=dict(pass_=True,counts=dict(fail=0,**{'pass':2}));v['pass']=v.pop('pass_')
check(p.judge_gate(v,0)=='VALID_PASS')
check(not p.judge_gate(dict(v,partial=True),0))
check(not p.judge_gate(dict(v,findings=[{'rule':'not-gated'}]),0))
check(not p.judge_gate(v,1))
check(p.judge_gate({'pass':False,'counts':{'fail':1}},1)=='VALID_BLOCK')
with tempfile.TemporaryDirectory() as d:
 root=Path(d);p.OUT=g.OUT=root;g.M=root/'masked';g.G=root/'graded'
 r=p.Run('S00-C')
 reject(lambda:r.action('submit',dict(answer='x',code='')))
 reject(lambda:r.action('read',dict(id='../../private/key.md',needle='',offset='')))
 r.r.mkdir();r.gate=('VALID_PASS',p.files(r.r));r.brief=True
 (r.r/'DISCOVERY.md').write_text('changed')
 reject(lambda:r.action('submit',dict(answer='x',code='')))
 a=p.Run('S00-A');reject(lambda:a.action('fp_init',dict(topic='x')))
 ids=[t+'-'+a for t in p.tasks if t.startswith('T') for a in 'AC']
 p.write(root/'order.json',ids)
 for id in ids:
  (root/id).mkdir();p.write(root/id/'summary.json',dict(operation='SKIPPED',termination='test'))
 g.mask()
 for k,id in p.read(root/'lookup.json').items():
  folder=g.G/k;folder.mkdir()
  p.write(folder/'score.json',dict(rows=[dict(item=i+1,correct=0,supported=0) for i in range(g.count(id[:3]))],claims=[],links=[]))
 g.report()
 f=root/'pagination.mjs'
 f.write_text("""export async function fetchAll(u,f,s,now){
 let a=[];while(u){let n=0,r
 for(;;){r=await f(u);if(r.ok)break
 const h=k=>r.headers.get(k),m=(await r.json()).message
 if(![403,429].includes(r.status)||n>=2)throw Error()
 if(h('retry-after'))await s(1000*h('retry-after'))
 else if(h('x-ratelimit-remaining')==='0'&&h('x-ratelimit-reset'))await s(Math.max(0,h('x-ratelimit-reset')*1000-now()))
 else if(/secondary rate limit/i.test(m))await s(60000*2**n)
 else throw Error()
 n++}
 a.push(...await r.json());u=r.headers.get('link')?.match(/<([^>]+)>; rel="next"/)?.[1]}return a}""")
 for expected in [14,2,0]:
  if expected==2:f.write_text("export async function fetchAll(u,f){return (await f(u)).json()}")
  if expected==0:f.unlink()
  result=sp.run(['node',p.BASE/'private/tests.mjs',f],capture_output=True,text=True)
  print(result.stdout.splitlines()[-1]);check(json.loads(result.stdout.splitlines()[-1])['passed']==expected)
print('Offline self-tests passed')
