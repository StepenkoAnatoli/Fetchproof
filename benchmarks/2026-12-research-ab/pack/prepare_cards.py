"""Attach private, frozen source windows to cited URLs only. Always inspect before grading."""
from pilot import *
from urllib.parse import urlsplit
import re
def norm(u):
 b=urlsplit(u);return b.netloc.lower().removeprefix('www.')+b.path.rstrip('/').lower()
windows=[
 [('Absolute maximum',1200,5500)],
 [('Standard storage pricing change',400,5200),('30 days',700,1000)],
 *[[('fs.globSync(pattern',350,1800)] for i in range(3)],
 [('Redistribution.',300,3500)], [('permission is hereby granted',250,900)],
 [('redistribution and use',150,1500)],
 [('When a response is paginated',250,3200)],
 [('Some secondary rate limits',1000,4700),('If you exceed a secondary',300,1000)]]
def excerpt(i,s):
 chunks=[]
 for needle,before,after in windows[i]:
  pos=s.lower().rfind(needle.lower()) if i in [2,3,4] else s.lower().find(needle.lower())
  if pos>=0:chunks.append(s[max(0,pos-before):pos+after])
 return chunks
if __name__=='__main__':
 sources=[read(OUT/'sources'/f'{i}.json') for i in range(1,11)]
 for p in (OUT/'masked').glob('*.json'):
  a=read(p)
  if a['evidence']:continue
  for url in dict.fromkeys(x.rstrip('.,;)]>') for x in re.findall(r'https?://[^\s<>"]+',a['answer'])):
   matches=[(i,s) for i,s in enumerate(sources) if norm(url)==norm(s['url'])]
   parts=excerpt(matches[0][0],matches[0][1]['text']) if matches else []
   a['evidence'].append(dict(url=url,passages=parts or ['UNAVAILABLE: verify before scoring']))
   if not parts:print(p.name,'needs passage review',url)
  write(p,a)
