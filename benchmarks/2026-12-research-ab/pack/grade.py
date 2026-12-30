from pilot import *
import csv,re
M=OUT/'masked';G=OUT/'graded'
def key(t):
 return (BASE/'private/key.md').read_text().split('## '+t+'\n')[1].split('## ')[0].strip()
def count(t):return len(re.findall(r'^\d+ ',key(t),re.M))
def mask():
 order=read(OUT/'order.json')
 guard(len(set(order))==12 and all((OUT/id/'summary.json').exists() for id in order),'need twelve records')
 M.mkdir();G.mkdir()
 rng=random.SystemRandom();rng.shuffle(order);lookup={};rows=[]
 for id in order:
  t=id[:3];k=uuid.uuid4().hex[:10];lookup[k]=id
  p=OUT/id/'answer.json'
  text=read(p)['answer'] if p.exists() else ''
  packet=dict(task=tasks[t],key=key(t),answer=text,evidence=[])
  write(M/(k+'.json'),packet)
  rows.extend((k,i) for i in range(1,count(t)+1))
 write(OUT/'lookup.json',lookup)
 with (OUT/'blind.csv').open('w') as f:
  w=csv.writer(f);w.writerow(['card','item','correct','supported'])
  for k,i in random.Random(904).sample(sorted(rows),34):w.writerow([k,i,'',''])
 print('Review masked answers, append cited passages to evidence and hide lookup and grades.')
def valid(x,n):
 rows=x['rows']
 guard([r['item'] for r in rows]==list(range(1,n+1)) and all(type(r[k]) is int and r[k] in (0,1) for r in rows for k in ('correct','supported')),'invalid row grades')
 guard(isinstance(x['claims'],list) and isinstance(x['links'],list),'bad arrays')
def grade(k):
 live()
 guard(k in read(OUT/'lookup.json'),'card id')
 packet=read(M/(k+'.json'));n=count(read(OUT/'lookup.json')[k][:3])
 d=G/k;d.mkdir()
 if not packet['answer'].strip():
  x=dict(rows=[dict(item=i+1,correct=0,supported=0,reason='missing') for i in range(n)],claims=[],links=[])
 else:
  guard(packet['evidence'] or 'http' not in packet['answer'],'attach evidence or unavailable markers')
  guard(cap()>.025 and len(dump(packet).encode())<42000,'budget or packet size')
  body=dict(model=JUDGE,provider=provider(os.environ.get('GRADER_PROVIDER','google-ai-studio')),temperature=0,max_tokens=5000,
   messages=[dict(role='system',content=(BASE/'private/grader.txt').read_text()),dict(role='user',content=dump(packet))])
  res=call(body,d,120)
  x=json.loads(res['choices'][0]['message']['content'].strip().removeprefix('```json').removeprefix('```').removesuffix('```'))
 valid(x,n);write(d/'score.json',x)
def report():
 lookup=read(OUT/'lookup.json');scores={};arms={'A':[],'C':[]};pairs={}
 for k,id in lookup.items():
  x=read(G/k/'score.json');valid(x,count(id[:3]))
  for r in x['rows']:scores[k,r['item']]=(r['correct'],r['supported'])
  rows=x['rows'];s=read(OUT/id/'summary.json')
  good=sum(r['correct']*r['supported'] for r in rows)
  arms[id[-1]]+=rows
  pairs[id]=[good,len(rows),s['operation']]
  print(id,good,'/',len(rows),s['operation'],s['termination'])
 for arm,rows in arms.items():
  print(arm,'joint / correct / supported out of',len(rows),sum(r['correct']*r['supported'] for r in rows),sum(r['correct'] for r in rows),sum(r['supported'] for r in rows))
 for only in (False,True):
  ids=[id for id in pairs if id.endswith('-C') and (not only or pairs[id][2] in ('VALID_PASS','VALID_BLOCK'))]
  den=sum(pairs[i][1] for i in ids)
  print('verified subset' if only else 'assigned','pairs',len(ids),'C-A pp',100*sum(pairs[i][0]-pairs[i[:-1]+'A'][0] for i in ids)/den if den else 'N/A')
 agree=[0,0,0];n=0
 for a in csv.DictReader((OUT/'blind.csv').open()):
  if not all(a[f] in ('0','1') for f in ('correct','supported')):continue
  h,j=int(a['correct']),int(a['supported']);m,l=scores[a['card'],int(a['item'])]
  n+=1
  for i,v in enumerate([h==m,j==l,h*j==m*l]):agree[i]+=v
 print('human matches correctness/support/joint',agree,'out of',n,'of 34 planned')
def costs():
 total=0;missing=0
 for p in sorted(OUT.rglob('api.jsonl')):
  rows=[json.loads(l) for l in p.read_text().splitlines()]
  res=[r['response'] for r in rows if 'response' in r]
  missing+=len(rows)-2*len(res)
  for r in res:
   if r.get('usage',{}).get('cost') is None:missing+=1
   else:total+=r['usage']['cost']
 print('API USD logged',total,'unreconciled calls',missing,'add all outside charges')
if __name__=='__main__':
 cmd=sys.argv[1]
 if cmd=='grade':grade(sys.argv[2])
 else:{'report':report,'mask':mask,'costs':costs}[cmd]()
