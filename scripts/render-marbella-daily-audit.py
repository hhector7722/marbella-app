import json,io,math,urllib.request,textwrap
from PIL import Image,ImageDraw,ImageFont,PngImagePlugin
import sys,os
from pathlib import Path
from functools import lru_cache
from datetime import date
import re
D=json.load(open(sys.argv[1]))
out=sys.argv[2]
I=Image.new('RGB',(1240,1754));g=ImageDraw.Draw(I)
for y in range(1754): g.line((0,y,1240,y),fill=tuple(round(a+(b-a)*y/1754) for a,b in zip((22,57,96),(10,25,44))))
W='#f3f7ff'; M='#b2c9e0'; C='#7db9ff'; Y='#ffd075'
@lru_cache(maxsize=128)
def font(z,b=False):
 for path in (
  '/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if b else '')+'.ttf',
  '/usr/share/fonts/dejavu-sans-fonts/DejaVuSans'+('-Bold' if b else '')+'.ttf',
  '/usr/share/fonts/google-noto/NotoSans-'+('Bold' if b else 'Regular')+'.ttf',
 ):
  if Path(path).exists(): return ImageFont.truetype(path,z)
 return ImageFont.truetype('DejaVuSans'+('-Bold' if b else '')+'.ttf',z)
def tw(s,z,b=False): return g.textlength(str(s),font=font(z,b))
def T(x,y,s,z=21,b=False,c=W,anc='lt',maxw=None):
 while maxw is not None and z>10 and tw(s,z,b)>maxw: z-=1
 g.text((x,y),str(s),font=font(z,b),fill=c,anchor=anc)
def wrap_pixels(text,z,width):
 lines=[]; line=''
 for word in re.sub(r'(?<=\d) (?=€|%|min\b|h\b)', '\u00a0', str(text)).split(' '):
  candidate=(line+' '+word).strip()
  if line and tw(candidate,z)>width: lines.append(line); line=word
  else: line=candidate
 if line: lines.append(line)
 return lines
def R(x,y,a,b,c='#132d4a'):g.rounded_rectangle((x,y,a,b),radius=22,fill=c,outline='#416c96',width=2)
def E(n):return f'{n:,.2f}'.replace(',','_').replace('.',',').replace('_','.')+' €'
def S(t):return sum(int(a)*b for a,b in zip(t.split(':'),(3600,60,1)))
def pic(source,box):
 try:
  p=Image.open(source if Path(source).is_file() else io.BytesIO(urllib.request.urlopen(source,timeout=8).read())).convert('RGBA');p.thumbnail((box[2],box[2])); I.paste(p,(box[0]+(box[2]-p.width)//2,box[1]+(box[2]-p.height)//2),p)
 except Exception: pass
def product_thumbnail(source,x,y,size=52):
 if not source: return
 try:
  with urllib.request.urlopen(source,timeout=8) as response:
   p=Image.open(io.BytesIO(response.read())).convert('RGBA')
  # thumbnail never enlarges; the inset keeps even square photos inside the rounded corners.
  p.thumbnail((size-10,size-10), Image.Resampling.LANCZOS)
 except Exception: return
 tile=Image.new('RGBA',(size,size))
 ImageDraw.Draw(tile).rounded_rectangle((0,0,size-1,size-1),radius=9,fill='#ffffff')
 tile.alpha_composite(p,((size-p.width)//2,(size-p.height)//2))
 I.paste(tile,(x,y),tile)
 return True
# Accept the legacy title as well as an explicit ISO day, but render only the civil date.
def report_title(data):
 raw=data.get('day') or data['title']
 match=re.search(r'\d{4}-\d{2}-\d{2}',raw)
 if match:
  d=date.fromisoformat(match.group())
  weekdays=('Lunes','Martes','Miércoles','Jueves','Viernes','Sábado','Domingo')
  months=('enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre')
  return f'{weekdays[d.weekday()]} {d.day} de {months[d.month-1]} de {d.year}'
 raw=re.sub(r'^auditor[ií]a(?:\s+operativa)?\s*[·•:–—-]?\s*','',raw,flags=re.I)
 raw=re.sub(r'^(lunes|martes|miércoles|jueves|viernes|sábado|domingo),\s*',r'\1 ',raw,flags=re.I)
 return raw[:1].upper()+raw[1:]
T(44,51,report_title(D),54,True,maxw=1030)
if D.get('weather'):T(46,125,D['weather'],25,c=M,maxw=1020)
logo=os.environ.get('AUDIT_LOCAL_LOGO') or str(Path(__file__).resolve().parents[1]/'public/icons/logo-white.png')
pic(logo if Path(logo).is_file() else 'https://marbella-app.vercel.app/icons/logo-white.png',(1097,42,96))
for j,(h,v,s) in enumerate(D['cards']):
 x=44+j*293;R(x,176,x+274,278,'#1d456e')
 T(x+15,189,h,23,True,M,maxw=244)
 subw=tw(s,18) if s else 0
 T(x+15,228,v,31,True,maxw=244-subw-(10 if s else 0))
 T(x+260,238,s,18,c=Y if j==0 else M,anc='rt')
R(44,310,1196,1028);T(69,329,'Facturación por hora',35,True)
T(70,381,'Cada punto es el total de una hora, situado en el centro de ese tramo.',19,c=M)
ts=sorted((S(t),float(n)) for t,n in D['tickets'])
shifts=[s for s in D['shifts'] if S(s['b'])>S(s['a'])]
gaps=[(a,b) for (a,_),(b,_) in zip(ts,ts[1:]) if b-a>=600]; total=sum(b-a for a,b in gaps)
duration=ts[-1][0]-ts[0][0] if len(ts)>1 else 0
minutes=round(total/60)
if duration:
 T(1168,342,f'{minutes//60}:{minutes%60:02d} en huecos ≥10 min ({100*total/duration:.1f}%)'.replace('.',','),21,c=M,anc='rt')
bounds=[t for t,_ in ts]+[S(s[k]) for s in shifts for k in ('a','b')]
lo=min(bounds,default=8*3600);hi=max(bounds,default=21*3600)
if hi<=lo: hi=lo+3600
def X(t):return round(193+952*(t-lo)/(hi-lo))
def V(n):return round(650-190*n/ymax)
H={}
for t,n in ts:
 H[t//3600]=H.get(t//3600,0)+n
if H:
 step=max(50,math.ceil(max(H.values())/200)*50)
 ymax=max(step,step*math.ceil(max(H.values())/step))*1.12
 for n in range(0,int(ymax),step):T(180,V(n),f'{n} €',19,c=M,anc='rm')
 pt=[(X((max(h*3600,ts[0][0])+min((h+1)*3600,ts[-1][0]))/2),V(n)) for h,n in sorted(H.items())]
 if len(pt)>1:g.line(pt,fill=C,width=4)
 for (x,y),n in zip(pt,[H[h] for h in sorted(H)]):
  g.ellipse((x-5,y-5,x+5,y+5),fill='#173956',outline='#b8d5fa',width=2); T(x,y-27,f'{n:.0f}€',21,True,anc='mt')
else:T(660,565,'Sin tickets registrados',28,True,M,'mm')
g.line((193,650,1145,650),fill='#82a3c4',width=2)
for h in range(math.ceil(lo/3600),math.floor(hi/3600)+1):
 x=X(h*3600);g.line((x,651,x,657),fill=M);T(x,660,f'{h:02}:00',19,c=M,anc='mt')
if ts:
 for t in (ts[0][0],ts[-1][0]):T(X(t),682,f'{t//3600:02}:{t//60%60:02}',17,c=M,anc='mt')
# The lower rail marks only the start of each gap; length never encodes duration.
T(193,706,'Inicio de huecos entre tickets ≥10 min',19,True,Y)
T(1145,706,f'{len(gaps)} huecos · {minutes//60}:{minutes%60:02d} en total',19,c=M,anc='rt')
g.line((193,738,1145,738),fill='#456786',width=3)
labels=[]
for size,lane_count,row_step in ((16,6,18),(14,7,15),(12,8,13)):
 lanes=[-1e9]*lane_count; candidate=[]
 for a,b in gaps:
  x=X(a); label=f'{a//3600:02}:{a//60%60:02} · {round((b-a)/60)} min'
  width=tw(label,size,True)+10
  cx=max(193+width/2,min(1145-width/2,x))
  lane=next((i for i,end in enumerate(lanes) if cx-width/2>=end+5),None)
  if lane is None:break
  lanes[lane]=cx+width/2
  candidate.append((x,cx,lane,label))
 if len(candidate)==len(gaps):labels=candidate;break
if gaps and not labels:
 # On unusually dense days, retain every marked start and its compact label.
 size=10;row_step=13;lanes=[-1e9]*8
 for a,b in gaps:
  x=X(a);label=f'{a//3600:02}:{a//60%60:02} · {round((b-a)/60)} min'
  width=tw(label,size,True)+8
  cx=max(193+width/2,min(1145-width/2,x))
  lane=min(range(len(lanes)),key=lambda i:max(0,lanes[i]+5-(cx-width/2)))
  lanes[lane]=cx+width/2
  labels.append((x,cx,lane,label))
for x,cx,lane,label in labels:
 yy=752+lane*row_step
 g.line((x,741,x,yy-3),fill='#a87d45',width=1)
 g.ellipse((x-4,734,x+4,742),fill=Y)
for x,cx,lane,label in labels:
 yy=752+lane*row_step; width=tw(label,size,True)+10
 g.rectangle((cx-width/2,yy-2,cx+width/2,yy+size+2),fill='#132d4a')
 T(cx,yy,label,size,True,Y,'mt')
# Maintain a separate interval for each real shift. Manual entries are marked.
for i,s in enumerate(shifts):
 y=865+min(39,133/max(1,len(shifts)-1))*i; a,b=X(S(s['a'])),X(S(s['b']))
 T(70,y+4,s['first_name']+('*' if s.get('manual') else ''),23,True,maxw=116)
 g.rounded_rectangle((a,y,b,y+30),radius=15,fill='#237982',outline='#7adbcc')
 if b-a>=120:
  T(a+11,y+4,s['a'][:5],20,True);T(b-11,y+4,s['b'][:5],20,True,anc='rt')
 else:
  T((a+b)//2,y+5,s['a'][:5]+'–'+s['b'][:5],17,True,anc='mt',maxw=max(20,b-a-6))
R(44,1061,610,1697);R(630,1061,1196,1697)
T(65,1080,'Productos más vendidos',31,True,maxw=525);T(650,1080,'Conclusiones operativas',31,True,maxw=525)
photos={p['articulo_id']:p['photo_url'] for p in D['photos']}
product_buttons=[]
products=D['products'][:6]
for i,p in enumerate(products):
 y=1139+round(460*i/max(1,len(products)-1)); n=p['articulo_id']
 if n in photos and product_thumbnail(photos[n],65,y):
  product_buttons.append({'x':65,'y':y,'size':52,'alt':p['name'].capitalize()[:150],'src':photos[n]})
 T(128,y+3,p['name'].capitalize(),23,True,maxw=280)
 g.rounded_rectangle((128,y+40,338,y+48),radius=4,fill='#315476')
 g.rounded_rectangle((128,y+40,128+round(210*p['qty']/max(row['qty'] for row in products)),y+48),radius=4,fill=C)
 T(461,y+14,p['qty'],25,True,anc='rt',maxw=55);T(589,y+14,E(p['amt']),23,anc='rt',maxw=120)
conclusions=D['conclusions'][:5]
for z in range(22,15,-1):
 blocks=[(title,wrap_pixels(detail,z,495)) for title,detail in conclusions]
 heights=[35+len(lines)*(z+5) for _,lines in blocks]
 spare=530-sum(heights)
 if spare>=max(0,len(blocks)-1)*8:break
y=1138
gap=max(0,spare)/max(1,len(blocks)-1)
for i,((title,lines),height) in enumerate(zip(blocks,heights)):
 g.ellipse((653,y+7,664,y+18),fill=Y if i<3 or 'mano de obra' in title.casefold() else '#9fe4c8')
 T(678,y,title,25,True,maxw=495)
 for j,line in enumerate(lines):T(678,y+35+j*(z+5),line,z,c=M)
 y+=height+gap
meta=PngImagePlugin.PngInfo()
product_data=json.dumps(product_buttons[:12],ensure_ascii=True,separators=(',',':'))
if len(product_data)<=8160: meta.add_text('marbella-product-photos-v1',product_data)
I.save(out,dpi=(150,150),pnginfo=meta)
