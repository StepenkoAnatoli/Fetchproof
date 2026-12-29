"""No network or model. Check simulated runner sequencing, including a blocked delivery."""
import pilot as p
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import json
def adapter(cwd,op,arg=''):
 if op=='verify':return dict(ok=True,success=1)
 return dict(ok=True,markdown='simulated page')
def child(cwd,args,timeout):
 name=Path(args[0]).stem
 r=cwd/'research'
 if name=='new-project':
  r.mkdir();(r/'raw').mkdir();p.write(r/'plan.json',{'topic':'smoke'})
 if name=='research':
  p.write(r/'raw/.fetches.jsonl',dict(op='fetch',raw='a.md',bodySha256='dummy'))
 if name=='brief':(r/'BRIEF.md').write_text('brief')
 if name=='preflight':
  return SimpleNamespace(returncode=int(block),stdout=json.dumps({'pass':not block,'counts':{'pass':2,'fail':int(block)}}),stderr='')
 return SimpleNamespace(returncode=0,stdout=name,stderr='')
def call(body,d,timeout):
 name,arguments=next(responses)
 return dict(usage=dict(cost=.001,prompt_tokens=500,completion_tokens=100),choices=[dict(message=dict(tool_calls=[dict(id='test',type='function',function=dict(name=name,arguments=json.dumps(arguments)))]))])
print("SIMULATED ONLY. All usage and costs below are fictional.")
p.live=lambda:None;p.cap=lambda:3.95;p.call=call;p.child=child;p.adapter=adapter
for block in [False,True]:
 with TemporaryDirectory() as tmp:
  p.OUT=Path(tmp)
  p.write(p.OUT/"order.json",[])
  actions=[('fp_init',dict(topic='smoke')),('fp_decompose',{}),('fp_contract',dict(map='map',discovery='contract',plan=json.dumps(dict(topic='smoke',urls=[dict(url='https://example.org')])))),('fp_collect',{}),('fp_claims',dict(discovery='updated',evidence='evidence')),('fp_preflight',{})]
  if not block:actions.append(('fp_brief',{}))
  responses=iter(actions+[('submit',dict(answer='sample',code=''))])
  p.execute('S00-C')
  row=p.read(p.OUT/'S00-C/summary.json')
  p.guard(row['submitted'] and row['operation']==('VALID_BLOCK' if block else 'VALID_PASS'),'bad simulation')
