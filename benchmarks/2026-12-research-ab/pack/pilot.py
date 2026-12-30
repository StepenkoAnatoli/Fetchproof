"""Python 3.11+, standard library. Run from the extracted directory."""
from pathlib import Path
import json,sys,time,hashlib,os,subprocess as sp,urllib.request,random,uuid
BASE=Path(__file__).resolve().parent
OUT=BASE/'out'
def dump(x):return json.dumps(x,ensure_ascii=False)
def read(p):return json.loads(Path(p).read_text())
def write(p,x):Path(p).write_text(dump(x)+'\n')
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
tasks=read(BASE/'tasks.json')
prompts=read(BASE/'prompts.json')
ROUTE=os.getenv('ROUTE','http-keyless')
KIT=Path(os.getenv('FP_KIT','/nonexistent')).resolve()
MODEL='anthropic/claude-sonnet-4.6'
JUDGE='google/gemini-3.1-flash-lite'
def files(root):
 return {str(p.relative_to(root)):digest(p) for p in sorted(root.rglob('*')) if p.is_file() and 'overrides.log'!=p.name}
def judge_gate(v,rc):
 c=v.get('counts',{})
 if v.get('partial') or any(f.get('rule')=='not-gated' for f in v.get('findings',[])):return None
 if v.get('pass') is True and rc==0 and c.get('fail')==0 and c.get('pass',0)>0:return 'VALID_PASS'
 if v.get('pass') is False and rc==1 and c.get('fail',0)>0:return 'VALID_BLOCK'
 return None
def guard(test,msg):
 if not test:raise ValueError(msg)
def child(cwd,args,timeout=60):
 env={k:v for k,v in os.environ.items() if k in ('PATH','HOME','LANG','TMPDIR','TZ')}
 env.update(FP_KIT=str(KIT),ROUTE=ROUTE,FETCHPROOF_HOME=str(KIT))
 if ROUTE=='firecrawl-cli':env['FIRECRAWL_API_KEY']=os.environ['FIRECRAWL_API_KEY']
 return sp.run(['node',*map(str,args)],cwd=cwd,env=env,capture_output=True,text=True,timeout=timeout)
def adapter(cwd,op,arg=''):
 p=child(cwd,[BASE/'bridge.mjs',op,arg])
 guard(not p.returncode,p.stderr[-500:])
 return json.loads(p.stdout)
def manifest():
 return {'kit':files(KIT/'bin')|{'lib/'+k:v for k,v in files(KIT/'lib').items()},'route':ROUTE,
 'pack':{p.name:digest(p) for p in BASE.iterdir() if p.is_file()},'private':files(BASE/'private'),'sources':files(OUT/'sources')}
def freeze():
 guard(ROUTE=="http-keyless" or os.getenv("FIRECRAWL_BOUNDED")=="YES","bound paid retrieval first")
 guard(ROUTE in ('http-keyless','firecrawl-cli') and (KIT/'bin/research.mjs').is_file(),'check FP_KIT and ROUTE')
 guard((KIT/'lib/provenance.mjs').is_file(),'kit missing')
 guard(not (OUT/'freeze.json').exists(),'already frozen')
 src=OUT/'sources';src.mkdir(parents=True,exist_ok=True)
 for i,url in enumerate(read(BASE/'private/sources.json'),1):
  p=src/f'{i}.json'
  if not p.exists():
   r=adapter(src,'fetch',url)
   guard(r.get('ok') and r.get('markdown'),f'capture failed {url}')
   write(p,dict(url=url,utc=time.time(),text=r['markdown']))
  guard(read(p)['url']==url and read(p)['text'].strip(),'bad snapshot')
 rng=random.Random(4029);order=[]
 ids=sorted(k for k in tasks if k.startswith('T'));rng.shuffle(ids)
 for t in ids:order.extend(t+'-'+a for a in rng.sample(['A','C'],2))
 write(OUT/'order.json',order)
 write(OUT/'freeze.json',manifest())
 print('Review snapshots and order before smoke:',order)
def tool(name,fields):
 return dict(type='function',function=dict(name=name,description=DESC[name],parameters=dict(type='object',properties={k:{'type':'string'} for k in fields.split()},required=fields.split(),additionalProperties=False)))
DESC={'search':'Search public web for query.','fetch':'Fetch public HTTPS documentation URL.','read':'Read saved result ID or research file (relative to research/). needle and offset are strings, empty for beginning. Offset is absolute character index from which to search.','submit':'Submit final answer with citations. Empty code string unless implementation requested.','fp_init':'Initialize local project once.','fp_decompose':'Generate MAP.md.','fp_contract':'Save complete map, discovery and JSON plan strings.','fp_collect':'Run real collector.','fp_claims':'Save complete discovery and evidence Markdown strings.','fp_preflight':'Check current contract against evidence.','fp_brief':'Draft brief after PASS.'}
FIELDS={'search':'query','fetch':'url','read':'id needle offset','submit':'answer code','fp_init':'topic','fp_decompose':'','fp_contract':'map discovery plan','fp_collect':'','fp_claims':'discovery evidence','fp_preflight':'','fp_brief':''}
class Run:
 def __init__(self,id):
  self.id=id;self.t,_arm=id.split('-');self.arm=_arm[0];self.d=OUT/id;self.d.mkdir()
  self.w=self.d/'work';self.w.mkdir();self.r=self.w/'research'
  self.gate=None;self.collected=False;self.brief=False;self.stage='start';self.start=time.monotonic()
  self.i=self.o=self.n=0;self.cost=0.;self.saved={};self.done=False;self.last='SKIPPED'
  self.tools=[tool(k,v) for k,v in FIELDS.items() if self.arm=='C' or not k.startswith('fp_')]
 def log(self,**kw):
  with (self.d/'trace.jsonl').open('a') as f:f.write(dump(dict(at=time.time(),**kw))+'\n')
 def cmd(self,name,*args):
  a=[KIT/'bin'/(name+'.mjs'),*args];self.log(argv=list(map(str,a)))
  p=child(self.w,a,min(150,max(1,900-(time.monotonic()-self.start))))
  self.log(rc=p.returncode,stdout=p.stdout,stderr=p.stderr)
  return p
 def save(self,s):
  k='result-'+str(len(self.saved)+1);self.saved[k]=s
  return k+' ('+str(len(s))+' chars)\n'+s[:4500]
 def view(self,k):
  if k in self.saved:return self.saved[k]
  guard(self.arm=='C','use a result ID')
  p=(self.r/k.removeprefix('research/')).resolve()
  guard(p.is_relative_to(self.r.resolve()) and p.is_file() and p.suffix in ('.md','.json'),'use a research Markdown or JSON path')
  return p.read_text()
 def verify(self):
  v=adapter(self.w,'verify');self.log(ledger=v)
  guard(v['ok'] and v['success']>0 and not (self.r/'overrides.log').exists(),'ledger or override problem')
  return v
 def action(self,name,a):
  guard(name in FIELDS and set(a)==set(FIELDS[name].split()) and all(isinstance(x,str) for x in a.values()),'wrong arguments')
  if name in ('search','fetch'):
   q=next(iter(a.values())).strip()
   guard(q and (name=='search' or q.startswith('https://')),'public HTTPS only')
   data=adapter(self.w,name,q);self.log(retrieval=data)
   return self.save(data.get('markdown') or dump(data.get('results') or data))
  if name=='read':
   s=self.view(a['id']);off=max(0,int(a['offset'] or '0'));i=s.lower().find(a['needle'].lower(),off)
   return 'no match' if i<0 else str(i)+'/'+str(len(s))+'\n'+s[max(0,i-200):i+4500]
  if name=='submit':
   guard(a['answer'].strip() and (self.t=='T05' or not a['code']),'check answer/code')
   if self.arm=='C':
    guard(self.gate and self.gate[1]==files(self.r),'current gate required')
    self.verify()
    guard(self.gate[0]=='VALID_BLOCK' and not a['code'] or self.brief,'brief after PASS or unresolved answer after block required')
   write(self.d/'answer.json',a)
   if a['code']:(self.d/'pagination.mjs').write_text(a['code'])
   self.done=True;return 'received'
  guard(self.arm=='C','unavailable')
  if self.last=='SKIPPED':self.last='OPERATION_FAILURE'
  if name=='fp_init':
   guard(self.stage=='start','already initialized')
   p=self.cmd('new-project','.','--topic',a['topic'])
   if p.returncode==0:
    self.stage='init'
    full='exit 0\n'+(p.stdout+p.stderr)[:1200]+'\n--- research/DISCOVERY.md ---\n'+((self.r/'DISCOVERY.md').read_text() if (self.r/'DISCOVERY.md').exists() else '')+'\n--- research/plan.json ---\n'+((self.r/'plan.json').read_text() if (self.r/'plan.json').exists() else '')
    k='result-'+str(len(self.saved)+1);self.saved[k]=full;return k+' ('+str(len(full))+' chars)\n'+full
  elif name=='fp_decompose':
   guard(self.stage=='init','initialize once first')
   p=self.cmd('decompose','--transport',ROUTE,'--max-scrapes','0')
   if not p.returncode:
    self.stage='map'
    full='exit 0\n'+(p.stdout+p.stderr)[:1200]+'\n--- research/MAP.md ---\n'+((self.r/'MAP.md').read_text() if (self.r/'MAP.md').exists() else '')
    k='result-'+str(len(self.saved)+1);self.saved[k]=full;return k+' ('+str(len(full))+' chars)\n'+full
  elif name=='fp_contract':
   guard(self.stage in ('map','contract','collected','claims'),'generate map first')
   plan=json.loads(a['plan'])
   guard(isinstance(plan,dict) and plan.get('urls') and not plan.get('queries') and plan.get('topic')==read(self.r/'plan.json')['topic'],'use matching topic and URLs only')
   guard(set(plan)<=set(['topic','urls','queries']) and all(u['url'].startswith('https://') for u in plan['urls']),'only topic urls queries')
   for k,f in [('map','MAP.md'),('discovery','DISCOVERY.md'),('plan','plan.json')]:
    guard(a[k].strip(),'empty text')
    (self.r/f).write_text(a[k])
   self.gate=None;self.brief=False;self.stage='contract'
   return 'contract saved'
  elif name=='fp_collect':
   guard(self.stage in ('contract','collected','claims'),'contract first')
   self.gate=None;self.brief=False;self.last='COLLECTION_FAILURE'
   ledger=self.r/'raw/.fetches.jsonl'
   old=ledger.read_bytes() if ledger.exists() else b''
   p=self.cmd('research','--transport',ROUTE)
   if ledger.exists() and ledger.read_bytes().startswith(old) and fresh(ledger.read_bytes()[len(old):]):
    v=self.verify()
    self.log(new_ledger=digest(ledger),contract=digest(self.r/'DISCOVERY.md'),captures=files(self.r/'raw'))
    self.collected=True
   if self.collected:
    self.stage='collected';self.last='OPERATION_FAILURE'
    full=dump([str(f.relative_to(self.r)) for f in (self.r/'raw').glob('*.md')])+'\n'+(p.stdout+p.stderr)[:1200]+'\n--- research/EVIDENCE.md ---\n'+((self.r/'EVIDENCE.md').read_text() if (self.r/'EVIDENCE.md').exists() else '')
    k='result-'+str(len(self.saved)+1);self.saved[k]=full;return k+' ('+str(len(full))+' chars)\n'+full
  elif name=='fp_claims':
   guard(self.stage in ('collected','claims') and self.collected,'collect first')
   for k,f in [('discovery','DISCOVERY.md'),('evidence','EVIDENCE.md')]:
    guard(a[k].strip(),'empty text')
    (self.r/f).write_text(a[k])
   self.gate=None;self.brief=False;self.stage='claims';return 'claims saved'
  elif name=='fp_preflight':
   guard(self.stage=='claims','submit claims first')
   self.gate=None;self.brief=False;self.verify()
   p=self.cmd('preflight','--json')
   status=judge_gate(json.loads(p.stdout),p.returncode)
   guard(status,'no full judged verdict')
   self.gate=(status,files(self.r));self.log(gate=self.gate)
  elif name=='fp_brief':
   guard(self.gate and self.gate[0]=='VALID_PASS' and self.gate[1]==files(self.r),'pass required')
   p=self.cmd('brief',*(['--force'] if (self.r/'BRIEF.md').exists() else []))
   if not p.returncode and (self.r/'BRIEF.md').is_file():
    current=files(self.r)
    guard(all(current.get(k)==v for k,v in self.gate[1].items() if k!='BRIEF.md'),'research changed')
    self.gate=('VALID_PASS',current);self.brief=True
  else:raise ValueError('unknown tool')
  return self.save('exit '+str(p.returncode)+'\n'+p.stdout+p.stderr)
def fresh(data):
 return any(e.get('op')!='fail' and e.get('raw') and e.get('bodySha256') for e in (json.loads(l) for l in data.splitlines() if l.strip()))
def api(path,body=None,timeout=90):
 req=urllib.request.Request('https://openrouter.ai/api/v1/'+path,data=None if body is None else dump(body).encode(),
 headers={'Authorization':'Bearer '+os.environ['OPENROUTER_BENCH_API_KEY'],'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=timeout) as f:return json.load(f)
def cap():
 k=api('key')['data']
 guard(k.get('limit_remaining') is None or k['limit_remaining']>0,'OpenRouter key has no remaining limit')
 batch3_spent=max(0.0,float(k.get('usage') or 0.0)-14.79066195)
 ws_rem=float((k.get('effective_budget') or {}).get('remaining_usd') or 0.0)
 rem=min(6.00-batch3_spent,ws_rem-0.30)
 guard(rem>0,'$6.00 re-run cap or $0.30 workspace floor reached')
 return rem
def call(body,d,timeout):
 with (d/'api.jsonl').open('a') as f:
  f.write(dump({'request':body})+'\n');f.flush()
  r=api('chat/completions',body,timeout)
  f.write(dump({'response':r})+'\n')
 guard('usage' in r and 'cost' in r['usage'] and r['usage']['cost'] is not None,'reconcile bill before continuing')
 return r
def provider(name):
 return {'only':[name],'allow_fallbacks':False,'require_parameters':True}
def live():
 guard(os.getenv('PILOT_LIVE')=='YES' and read(OUT/'freeze.json')==manifest(),'freeze or live flag missing, or manifest changed')
 guard(ROUTE=='http-keyless' or os.getenv('FIRECRAWL_BOUNDED')=='YES','confirm separately bounded Firecrawl pool')
def execute(id):
 live()
 guard(id in ['S00-C','S00-C2','S00-C3','S00-C4','S00-C5']+read(OUT/'order.json')+[x+'2' for x in read(OUT/'order.json')]+[x+'3' for x in read(OUT/'order.json')] and id.split('-')[0] in tasks and id.split('-')[1][0] in 'AC','unexpected id')
 if not id.startswith('S00-'):
  s=read(OUT/'S00-C5/summary.json')
  guard(s['operation']=='VALID_PASS' and s['brief'] and s['submitted'] and os.getenv('SMOKE_REVIEWED')=='YES','smoke S00-C4 must pass, brief, and submit')
 rem_global=cap();guard(rem_global>=.15,'insufficient remaining API allowance');run_usd_cap=min(0.45,rem_global-0.05)
 r=Run(id)
 reason='step_limit';messages=[dict(role='system',content=prompts['common']+' '+prompts[r.arm]),dict(role='user',content=tasks[r.t])]
 try:
  for step in range(40):
   left=900-(time.monotonic()-r.start)
   if left<2:reason='time_limit';break
   # Reserve full prompt estimate based on last provider count and new tool results.
   # Keep prior observations available on disk without replaying entire pages each step.
   for previous in messages[2:-4]:
    if previous['role']=='tool' and len(previous['content'])>260:
     tag=' [template compacted; use read(id) or read(filename)]' if '--- research/' in previous['content'] else ' [compacted; use read(id)]'
     previous['content']=previous['content'][:180]+tag
    elif previous['role']=='assistant' and previous.get('tool_calls'):
     for tc in previous['tool_calls']:
      if len(tc['function'].get('arguments',''))>600:
       tc['function']['arguments']='{"_compacted":"saved on disk"}'
   est=int(1.2*(r.prev_input+r.prev_output)+sum(len(dump(x).encode()) for x in messages[r.prev_len:]))+400 if step else len(dump([messages,r.tools]).encode())+500
   n=min(4200,12000-r.o,int((run_usd_cap-r.cost-est*.000003)/.000015))
   if n<150 or r.i+est>150000:reason='budget_stop';break
   body=dict(model=MODEL,provider=provider('anthropic'),messages=messages,tools=r.tools,tool_choice='required',temperature=0,max_tokens=n)
   result=call(body,r.d,min(120,left))
   u=result['usage'];r.cost+=u['cost'];r.i+=u['prompt_tokens'];r.o+=u['completion_tokens']
   r.prev_input=u['prompt_tokens'];r.prev_output=u['completion_tokens']
   msg=result['choices'][0]['message'];calls=msg.get('tool_calls') or []
   if not calls:reason='no_tool_call';break
   messages.append({'role':'assistant','content':msg.get('content') or '', 'tool_calls':calls})
   r.prev_len=len(messages)
   for c in calls:
    if time.monotonic()-r.start>=900:raise TimeoutError()
    f=c['function'];r.log(tool=f)
    if r.arm=="C" and len(calls)>1 and f["name"]=="submit" and any(x["function"]["name"].startswith("fp_") for x in calls):
     messages.append(dict(role="tool",tool_call_id=c["id"],content="Submit separately after observing the workflow results."));continue
    try:
     value=r.action(f['name'],json.loads(f['arguments']))
    except (ValueError,KeyError,TypeError,IndexError,AttributeError) as e:
     value='Tool error: '+str(e)[:500]
    r.log(result=value)
    messages.append(dict(role='tool',tool_call_id=c['id'],content=value))
    if r.done:break
   if r.done:reason='submitted';break
   if r.cost>=run_usd_cap or r.i>=150000 or r.o>=12000:reason='budget_stop';break
 except (TimeoutError,sp.TimeoutExpired) as e:reason='timeout';r.log(error=str(e))
 except Exception as e:reason='runner_or_provider_error';r.log(error=str(e));raise
 finally:
  op='BASELINE' if r.arm=='A' else r.last
  if r.gate and r.gate[1]==files(r.r) and not (r.r/'overrides.log').exists():op=r.gate[0]
  row=dict(id=id,operation=op,termination=reason,submitted=r.done,brief=r.brief,usd=r.cost,input=r.i,output=r.o,seconds=round(time.monotonic()-r.start,2),overrun=r.cost>0.45 or r.i>150000 or r.o>12000)
  write(r.d/'summary.json',row);print(row)
if __name__=='__main__':
 if sys.argv[1:]==['freeze']:freeze()
 elif len(sys.argv)==3 and sys.argv[1]=='run':execute(sys.argv[2])
 else:sys.exit('python3 pilot.py freeze | run S00-C | run T01-A ...')
