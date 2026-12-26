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
T(70,381,'Azul: total de la hora, no venta instantánea · Naranja: minutos entre tickets',19,c=M,maxw=1060)
ts=sorted((S(t),float(n)) for t,n in D['tickets'])
shifts=[s for s in D['shifts'] if S(s['b'])>S(s['a'])]
gaps=[(a,b) for (a,_),(b,_) in zip(ts,ts[1:]) if b-a>=600]; total=sum(b-a for a,b in gaps)
minutes=round(total/60)
T(1168,342,f'{len(gaps)} huecos sin tickets ≥10 min · {minutes//60} h {minutes%60:02d} min',20,c=M,anc='rt')
bounds=[t for t,_ in ts]+[S(s[k]) for s in shifts for k in ('a','b')]
lo=min(bounds,default=8*3600);hi=max(bounds,default=21*3600)
if hi<=lo: hi=lo+3600
def X(t):return round(193+952*(t-lo)/(hi-lo))
def V(n):return round(660-180*n/ymax)
H={}
for t,n in ts:
 H[t//3600]=H.get(t//3600,0)+n
gap_max=max((b-a for a,b in gaps),default=3600)/60
gap_ceiling=max(50,math.ceil(gap_max/10)*10)
gap_scale=145/gap_ceiling
marks=[(X(a),a,round((b-a)/60)) for a,b in gaps]
bar_tops=[660-round(mins*gap_scale) for _,_,mins in marks]
# Draw the duration columns behind the sales line, at the exact start of each gap.
for (x,_,_),top in zip(marks,bar_tops):
 g.line((x,top,x,658),fill='#b77a35',width=8)
if H:
 step=max(50,math.ceil(max(H.values())/200)*50)
 ymax=max(step,step*math.ceil(max(H.values())/step))*1.12
 for n in range(0,int(ymax),step):T(180,V(n),f'{n} €',19,c=M,anc='rm')
 pt=[(X((max(h*3600,ts[0][0])+min((h+1)*3600,ts[-1][0]))/2),V(n)) for h,n in sorted(H.items())]
 if len(pt)>1:g.line(pt,fill=C,width=4)
 for (x,y),n in zip(pt,[H[h] for h in sorted(H)]):
  g.ellipse((x-5,y-5,x+5,y+5),fill='#173956',outline='#b8d5fa',width=2)
  amount=f'{n:.0f}€';half=tw(amount,21,True)/2
  g.rounded_rectangle((x-half-6,y-32,x+half+6,y-3),radius=6,fill='#132d4a')
  T(x,y-27,amount,21,True,anc='mt')
else:T(660,630,'Sin tickets registrados',28,True,M,'mm')
g.line((193,660,1145,660),fill='#82a3c4',width=2)
if gaps:
 T(1180,493,'min',13,c='#e0a25d',anc='rt')
 for value in (0,gap_ceiling//2,gap_ceiling):
  T(1180,660-round(value*gap_scale),f"{value}'",14,c='#e0a25d',anc='rt')
# Each gap has one compact label. Four heights leave room for crowded periods.
labels=[(f'{a//3600:02}:{a//60%60:02}',f" ({mins}')") for _,a,mins in marks]
label_half=[(tw(hour,18,True)+tw(duration,18))/2 for hour,duration in labels]
lanes=[];last_x=[-1000]*4;lane_count=[0]*4
for x,_,mins in marks:
 preferred=2 if mins>=35 else 1 if mins>=25 else 3 if mins<=18 else 0
 lane=min(range(4),key=lambda j:3*max(0,120-(x-last_x[j]))+(14 if j!=preferred else 0)+lane_count[j]*2)
 lanes.append(lane);last_x[lane]=x;lane_count[lane]+=1
label_x=[float(x) for x,_,_ in marks]
for lane in range(4):
 ids=[i for i,j in enumerate(lanes) if j==lane]
 for _ in range(40):
  for left,right in zip(ids,ids[1:]):
   overlap=label_half[left]+label_half[right]+10-(label_x[right]-label_x[left])
   if overlap>0:label_x[left]-=overlap/2;label_x[right]+=overlap/2
  if ids:
   shift=max(0,193+label_half[ids[0]]-label_x[ids[0]])-max(0,label_x[ids[-1]]-(1145-label_half[ids[-1]]))
   for i in ids:label_x[i]+=shift
for (x,_,_),top,lx,lane in zip(marks,bar_tops,label_x,lanes):
 ly=(414,447,480,680)[lane]
 if lane==3:
  if abs(lx-x)>5:g.line((x,663,lx,ly-3),fill='#a97842',width=1)
 else:
  if top>ly+24 or abs(lx-x)>5:g.line((lx,ly+25,x,top-4),fill='#a97842',width=1)
for lx,lane,(hour,duration) in zip(label_x,lanes,labels):
 ly=(414,447,480,680)[lane]
 half=(tw(hour,18,True)+tw(duration,18))/2
 g.rounded_rectangle((lx-half-6,ly-3,lx+half+6,ly+25),radius=6,fill='#132d4a')
 start=lx-half
 T(start,ly,hour,18,True,W)
 T(start+tw(hour,18,True),ly,duration,18,c=W)
# The hour row remains below the integrated chart.
for h in range(math.ceil(lo/3600),math.floor(hi/3600)+1):
 x=X(h*3600)
 T(x,740,f'{h:02}:00',18,c=W,anc='mt')
# Maintain a separate interval for each real shift. Manual entries are marked.
T(70,761,'Fichajes',17,True,M)
if any(s.get('manual') for s in shifts):T(1160,761,'* manual',15,c=M,anc='rt')
for i,s in enumerate(shifts):
 y=790+min(50,200/max(1,len(shifts)-1))*i; a,b=X(S(s['a'])),X(S(s['b']))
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
