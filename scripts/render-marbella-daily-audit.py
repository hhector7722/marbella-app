import json,io,math,urllib.request,textwrap
from PIL import Image,ImageDraw,ImageFont,PngImagePlugin
import sys
from datetime import date
import re
D=json.load(open(sys.argv[1]))
out=sys.argv[2]
I=Image.new('RGB',(1240,1754));g=ImageDraw.Draw(I)
for y in range(1754): g.line((0,y,1240,y),fill=tuple(round(a+(b-a)*y/1754) for a,b in zip((22,57,96),(10,25,44))))
W='#f3f7ff'; M='#b2c9e0'; C='#7db9ff'; Y='#ffd075'
def T(x,y,s,z=21,b=False,c=W,anc='lt'):
 f=ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans'+('-Bold' if b else '')+'.ttf',z)
 g.text((x,y),str(s),font=f,fill=c,anchor=anc)
def R(x,y,a,b,c='#132d4a'):g.rounded_rectangle((x,y,a,b),radius=22,fill=c,outline='#416c96',width=2)
def E(n):return f'{n:,.2f}'.replace(',','_').replace('.',',').replace('_','.')+' €'
def S(t):return sum(int(a)*b for a,b in zip(t.split(':'),(3600,60,1)))
def pic(source,box):
 try:
  p=Image.open(io.BytesIO(urllib.request.urlopen(source,timeout=4).read())).convert('RGBA');p.thumbnail((box[2],box[2])); I.paste(p,(box[0]+(box[2]-p.width)//2,box[1]+(box[2]-p.height)//2),p)
 except Exception: pass
def product_thumbnail(source,x,y,size=48):
 if not source: return
 try:
  with urllib.request.urlopen(source,timeout=4) as response:
   p=Image.open(io.BytesIO(response.read())).convert('RGBA')
  # thumbnail never enlarges; the inset keeps even square photos inside the rounded corners.
  p.thumbnail((size-8,size-8), Image.Resampling.LANCZOS)
 except Exception: return
 tile=Image.new('RGBA',(size,size))
 ImageDraw.Draw(tile).rounded_rectangle((0,0,size-1,size-1),radius=8,fill='#ffffff')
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
T(44,55,report_title(D),46,True)
if D.get('weather'):T(46,125,D['weather'],21,c=M)
pic('https://marbella-app.vercel.app/icons/logo-white.png',(1097,42,96))
for j,(h,v,s) in enumerate(D['cards']):
 x=44+j*293;R(x,176,x+274,278,'#1d456e');T(x+15,189,h,20,True,M);T(x+15,225,v,27,True);T(x+260,237,s,16,c=Y if j==0 else M,anc='rt')
R(44,310,1196,1028);T(69,331,'Ventas',30,True)
ts=[(S(t),float(n)) for t,n in D['tickets']]; assert ts and D['shifts']
gaps=[(a,b) for (a,_),(b,_) in zip(ts,ts[1:]) if b-a>=300]; total=sum(b-a for a,b in gaps)
T(1168,344,f'{total//3600}:{total//60%60:02d} sin ventas ({100*total/(ts[-1][0]-ts[0][0]):.1f}%)'.replace('.',','),20,c=M,anc='rt')
lo=min(S(s['a']) for s in D['shifts']);hi=max(S(s['b']) for s in D['shifts'])
def X(t):return round(193+952*(t-lo)/(hi-lo))
def V(n):return round(739-235*n/ymax)

H={}
for t,n in ts:H[t//3600]=H.get(t//3600,0)+n
step=max(50,math.ceil(max(H.values())/200)*50); ymax=step*math.ceil(max(H.values())/step)*1.12
for n in range(0,int(ymax),step):T(180,V(n),f'{n} €',16,c=M,anc='rm')
G=[(a,b) for a,b in gaps if b-a>=600]
for i,(a,b) in enumerate(G):
 l,r=X(a),X(b);g.rectangle((l,492,r,737),fill='#61503c')
 for y in range(492,738,9):
  k=min(r-l,y-492);g.line((l,y,l+k,y-k),fill='#bc8a45',width=2)
 mid=(l+r)//2; yy=388+52*(i%2);T(mid,yy,f'{a//3600:02}:{a//60%60:02}',18,True,Y,'mt');T(mid,yy+22,f'{round((b-a)/60)} min',17,c=Y,anc='mt');g.line((mid,yy+44,mid,488),fill='#bd8c48')
pt=[(X((max(h*3600,ts[0][0])+min((h+1)*3600,ts[-1][0]))/2),V(n)) for h,n in sorted(H.items())]
g.line(pt,fill=C,width=4)
for (x,y),n in zip(pt,[H[h] for h in sorted(H)]):
 g.ellipse((x-5,y-5,x+5,y+5),fill='#173956',outline='#b8d5fa',width=2); T(x,y-24,f'{n:.0f}€',18,True,anc='mt')
g.line((193,739,1145,739),fill='#82a3c4',width=2)
for h in range(math.ceil(lo/3600),math.floor(hi/3600)+1):
 x=X(h*3600);g.line((x,740,x,746),fill=M);T(x,749,f'{h:02}:00',16,c=M,anc='mt')
for t in (ts[0][0],ts[-1][0]):T(X(t),773,f'{t//3600:02}:{t//60%60:02}',16,c=M,anc='mt')
for i,s in enumerate(D['shifts']):
 y=817+min(49,169/max(1,len(D['shifts'])-1))*i; a,b=X(S(s['a'])),X(S(s['b']));T(70,y+5,s['first_name'],20,True)
 g.rounded_rectangle((a,y,b,y+30),radius=15,fill='#237982',outline='#7adbcc');T(a+11,y+6,s['a'][:5],17,True);T(b-11,y+6,s['b'][:5],17,True,anc='rt')
R(44,1061,610,1697);R(630,1061,1196,1697)
T(65,1084,'Productos más vendidos',27,True);T(650,1084,'Conclusiones operativas',27,True)
photos={p['articulo_id']:p['photo_url'] for p in D['photos']}
product_buttons=[]
for i,p in enumerate(D['products']):
 y=1143+91*i; n=p['articulo_id']
 if n in photos and product_thumbnail(photos[n],65,y):
  product_buttons.append({'x':65,'y':y,'size':48,'alt':p['name'].capitalize()[:150],'src':photos[n]})
 T(125,y+5,p['name'].capitalize(),18,True);g.rounded_rectangle((125,y+37,335,y+45),radius=4,fill='#315476'); g.rounded_rectangle((125,y+37,125+round(210*p['qty']/max(row['qty'] for row in D['products'])),y+45),radius=4,fill=C)
 T(461,y+14,p['qty'],21,True,anc='rt');T(589,y+14,E(p['amt']),20,anc='rt')
for i,(title,detail) in enumerate(D['conclusions']):
 y=1143+109*i;g.ellipse((653,y+7,664,y+18),fill=Y if i<3 else '#9fe4c8');T(678,y,title,21,True)
 for j,l in enumerate(textwrap.wrap(detail,49)):T(678,y+36+j*25,l,18,c=M)
meta=PngImagePlugin.PngInfo()
product_data=json.dumps(product_buttons[:12],ensure_ascii=True,separators=(',',':'))
if len(product_data)<=8160: meta.add_text('marbella-product-photos-v1',product_data)
I.save(out,dpi=(150,150),pnginfo=meta)
