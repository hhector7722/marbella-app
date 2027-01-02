'use client';

import { useEffect, useMemo, useState } from 'react';
import { addDays, differenceInCalendarDays, format, parseISO, startOfMonth } from 'date-fns';
import { ArrowLeft, ChevronRight, Search } from 'lucide-react';
import { Modal } from '@/components/ui/modal';
import { createClient } from '@/utils/supabase/client';
import { ProductRankingThumbnail } from './ProductRankingThumbnail';

type Range = { start: string; end: string };
type Product = { articulo_id: number; nombre_articulo: string; cantidad_total: number; total_ingresos: number };
type Point = { date: string; units: number; sales: number };
type Series = { units: number; sales: number; tickets: number; days: Point[]; hours: { hour: number; units: number; sales: number }[]; historicalDays: number };
type Ticket = { numero_documento: string; fecha: string; hora_cierre: string; total_documento: number };
type Report = { products: Product[]; tickets: Ticket[]; hasMore: boolean; historicalCoverage?: { days: number } };
const iso = (d: Date) => format(d, 'yyyy-MM-dd');
const short = (v: string) => format(parseISO(v), 'dd/MM');
const full = (v: string) => format(parseISO(v), 'dd/MM/yyyy');
const money = (v: number) => v.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' });
const number = (v: number) => v.toLocaleString('es-ES', { maximumFractionDigits: 2 });
const normal = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const field = 'min-w-0 rounded-lg border border-white/25 bg-white/10 px-2 py-2 text-sm text-white [color-scheme:dark]';
const button = 'rounded-lg border border-white/25 px-3 py-2 text-xs font-semibold hover:bg-white/10';
const panel = 'rounded-xl border border-white/15 bg-white/[0.05] p-3';
function previous(r: Range): Range {
    const length = differenceInCalendarDays(parseISO(r.end), parseISO(r.start)) + 1;
    return { start: iso(addDays(parseISO(r.start), -length)), end: iso(addDays(parseISO(r.start), -1)) };
}
function delta(current: number, before: number) {
    if (before === 0) return null;
    const change = (current - before) / Math.abs(before) * 100;
    return { text: (change > 0 ? '+' : '') + change.toFixed(1).replace('.', ',') + '%', positive: change >= 0 };
}
function Stat({ label, value, change }: { label: string; value: string; change?: ReturnType<typeof delta> }) {
    return <div className="min-w-0 rounded-lg border border-white/15 bg-white/[0.07] p-2.5">
        <p className="text-[11px] text-white/65">{label}</p><p className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl">{value}</p>
        {change && <p className={'text-xs ' + (change.positive ? 'text-emerald-300' : 'text-rose-300')}>{change.text}</p>}
    </div>;
}
function Evolution({ series, comparison, range, compareRange, metric }: { series: Series; comparison: Series | null; range: Range; compareRange: Range; metric: 'units' | 'sales' }) {
    const length = differenceInCalendarDays(parseISO(range.end), parseISO(range.start)) + 1;
    const maxLength = Math.max(2, length);
    const values = [...series.days, ...(comparison?.days ?? [])].map(d => d[metric]);
    const low = Math.min(0, ...values), high = Math.max(1, ...values);
    const y = (v: number) => 12 + (high - v) / (high - low) * 126;
    const x = (n: number) => 12 + n / (maxLength - 1) * 576;
    function lines(data: Series, start: string) {
        const segments: string[] = [];
        let last = -2;
        for (const point of data.days) {
            const n = differenceInCalendarDays(parseISO(point.date), parseISO(start));
            if (n < 0 || n >= length) continue;
            const xy = x(n) + ',' + y(point[metric]);
            if (n !== last + 1) segments.push('M' + xy);
            else segments[segments.length - 1] += ' L' + xy;
            last = n;
        }
        return segments;
    }
    const label = metric === 'units' ? number : money;
    return <div className="min-w-0">
        <div className="flex items-center justify-between text-[10px] text-white/55"><span>{label(high)}</span><span>{comparison ? 'Actual / anterior' : 'Periodo actual'}</span></div>
        <svg viewBox="0 0 600 150" className="h-auto w-full" role="img" aria-label="Evolución diaria: los días sin tickets se muestran como huecos">
            <line x1="12" x2="588" y1={y(0)} y2={y(0)} stroke="currentColor" opacity=".18"/>
            {comparison && lines(comparison, compareRange.start).map((d,i)=><path key={'p'+i} d={d} stroke="#b5c6e1" opacity=".65" strokeWidth="2" strokeDasharray="5 4" fill="none"/>)}
            {lines(series, range.start).map((d,i)=><path key={i} d={d} stroke="#60a5fa" strokeWidth="3" strokeLinejoin="round" fill="none"/>)}
            {series.days.map(d=><circle key={d.date} cx={x(differenceInCalendarDays(parseISO(d.date),parseISO(range.start)))} cy={y(d[metric])} r={length>60?1.5:3} fill="#93c5fd"><title>{short(d.date)} · {label(d[metric])}</title></circle>)}
        </svg>
        <div className="flex justify-between text-[10px] text-white/55"><span>{short(range.start)}</span><span>{short(range.end)}</span></div>
    </div>;
}

export default function ProductSalesModal({ onClose, initial, latestDate, thumbnails }: { onClose: () => void; initial: Range; latestDate: string; thumbnails: Record<number,string> }) {
    const supabase = useMemo(() => createClient(), []);
    const [range, setRange] = useState(initial);
    const [draft, setDraft] = useState(initial);
    const [compare, setCompare] = useState(true);
    const [query, setQuery] = useState('');
    const [selected, setSelected] = useState<Product | null>(null);
    const [ranking, setRanking] = useState<{ key: string; report: Report | null; error: boolean }>({ key:'',report:null,error:false });
    const [catalog, setCatalog] = useState<{ id:number; nombre:string }[]>([]);
    const [catalogError, setCatalogError] = useState(false);
    const [detail, setDetail] = useState<{ key:string; data:Series|null; comparison:Series|null; error:boolean; comparisonError:boolean }>({key:'',data:null,comparison:null,error:false,comparisonError:false});
    const [metric, setMetric] = useState<'units'|'sales'>('units');
    const [showTickets, setShowTickets] = useState(false);
    const [tickets, setTickets] = useState<{key:string; rows:Ticket[]; more:boolean; error:boolean; offset:number}>({key:'',rows:[],more:false,error:false,offset:0});
    const [page, setPage] = useState(0);
    const [cost, setCost] = useState<{ id:number; value:number|null; variants?: { label:string; value:number|null }[] }>({id:-1,value:null});
    const [retry, setRetry] = useState(0);
    const key = range.start + ':' + range.end;
    const compareRange = previous(range);
    const detailKey = key + ':' + selected?.articulo_id + ':' + compare + ':' + retry;
    const ticketKey = key + ':' + selected?.articulo_id;
    const valid = draft.start && draft.end && draft.start <= draft.end && draft.end <= latestDate && differenceInCalendarDays(parseISO(draft.end),parseISO(draft.start)) <= 365;
    const apply = (r: Range) => { setRange(r); setDraft(r); setPage(0); setShowTickets(false); };
    useEffect(() => {
        let alive = true;
        void supabase.rpc('get_ventas_crossfilter',{p_start_date:range.start,p_end_date:range.end,p_limit:1}).then(({data,error})=>{
            if(alive)setRanking({key,report:error?null:data as Report,error:!!error});
        });
        return ()=>{alive=false};
    },[supabase,range.start,range.end,key,retry]);
    useEffect(() => {
        let alive = true;
        void (async () => {
            const rows:{id:number;nombre:string}[]=[];
            for(let offset=0; ; offset+=500) {
                const {data,error}=await supabase.from('bdp_articulos').select('id,nombre').order('id').range(offset,offset+499);
                if(!alive)return;
                if(error){setCatalogError(true);break;}
                rows.push(...(data??[]));
                if(!data || data.length<500)break;
            }
            if(alive)setCatalog(rows);
        })();
        return ()=>{alive=false};
    },[supabase]);
    const products = useMemo(()=>{
        const sold = ranking.key===key ? ranking.report?.products??[] : [];
        const map = new Map<number,Product>(sold.filter(p=>p.articulo_id!=null).map(p=>[p.articulo_id,p]));
        if(query.trim()) for(const c of catalog) if(!map.has(c.id))map.set(c.id,{articulo_id:c.id,nombre_articulo:c.nombre,cantidad_total:0,total_ingresos:0});
        return [...map.values()].filter(p=>normal(p.nombre_articulo).includes(normal(query.trim()))).sort((a,b)=>b.cantidad_total-a.cantidad_total||a.nombre_articulo.localeCompare(b.nombre_articulo,'es'));
    },[ranking,key,query,catalog]);
    const id=selected?.articulo_id;
    useEffect(()=>{
        if(id==null)return;
        let alive=true;
        const request=(r:Range)=>supabase.rpc('get_product_sales_series',{p_start_date:r.start,p_end_date:r.end,p_product_id:id});
        void Promise.all([request(range),compare?request(previous(range)):Promise.resolve(null)]).then(([a,b])=>{
            if(alive)setDetail({key:detailKey,data:a.error?null:a.data as Series,comparison:b&&!b.error?b.data as Series:null,error:!!a.error,comparisonError:!!b?.error});
        });
        return ()=>{alive=false};
    },[supabase,id,range,compare,detailKey]);
    useEffect(()=>{
        if(id==null)return;
        let alive=true;
        void (async()=>{
            const recipeCost=async(recipeId:string,factor:number)=>{
                const c=await supabase.rpc('get_recipe_cost_v2',{p_recipe_id:recipeId});
                const price=Number(c.data?.total_cost_eur);
                const basis=Array.isArray(c.data?.components)&&c.data.components.some((component: {kind?:string})=>component.kind==='ingredient');
                return !c.error&&c.data?.ok===true&&basis&&c.data?.total_cost_eur!=null&&Number.isFinite(price)&&price>=0&&Number.isFinite(factor)&&factor>0?price*factor:null;
            };
            const native=await supabase.from('bdp_native_recipe_variants').select('recipe_id,title_es,native_proportion').eq('articulo_id',id).order('native_proportion');
            // Native preparations cannot share the cost of the legacy PLU's single recipe.
            // If the variant lookup fails, do not publish a potentially incorrect cost.
            if(native.error){if(alive)setCost({id,value:null});return;}
            if(native.data?.length){
                const variants=await Promise.all(native.data.map(async v=>({label:v.title_es,value:await recipeCost(v.recipe_id,1)})));
                if(alive)setCost({id,value:null,variants});
                return;
            }
            const m=await supabase.from('map_tpv_receta').select('recipe_id,factor_porcion').eq('articulo_id',id).maybeSingle();
            if(m.error||!m.data?.recipe_id){if(alive)setCost({id,value:null});return;}
            const value=await recipeCost(m.data.recipe_id,Number(m.data.factor_porcion));
            if(alive)setCost({id,value});
        })();
        return ()=>{alive=false};
    },[supabase,id]);
    useEffect(()=>{
        if(!showTickets||id==null)return;
        let alive=true;
        void supabase.rpc('get_ventas_crossfilter',{p_start_date:range.start,p_end_date:range.end,p_product_id:id,p_offset:page,p_limit:20}).then(({data,error})=>{
            if(!alive)return;
            const result=data as Report|null;
            setTickets(old=>({key:ticketKey,rows:error?(old.key===ticketKey?old.rows:[]):page>0&&old.key===ticketKey?[...old.rows,...(result?.tickets??[])]:result?.tickets??[],more:!!result?.hasMore,error:!!error,offset:page}));
        });
        return ()=>{alive=false};
    },[supabase,showTickets,id,range,page,ticketKey]);
    const s=detail.key===detailKey?detail.data:null;
    const p=detail.key===detailKey?detail.comparison:null;
    const pick=(product:Product)=>{setSelected(product);setPage(0);setShowTickets(false);};
    const complete=!!s&&s.historicalDays===0&&s.days.length>0;
    const comparisonComplete=complete&&!!p&&p.historicalDays===0&&p.days.length>0;
    return <Modal open onClose={onClose} title="Estadísticas de productos" variant="work" scheme="dark" instance="ventas-product-statistics" className="!max-w-[1080px] text-white">
        <div data-component="ProductSalesModal" className="space-y-3 pb-2 text-white">
            <div className="flex flex-wrap items-end gap-2">
                <button className={button} onClick={()=>apply({start:iso(addDays(parseISO(latestDate),-6)),end:latestDate})}>7 días</button>
                <button className={button} onClick={()=>apply({start:iso(startOfMonth(parseISO(latestDate))),end:latestDate})}>Este mes</button>
                <div className="grid min-w-0 flex-1 grid-cols-2 gap-2 sm:flex-none">
                    <label className="min-w-0 text-[11px] text-white/65">Desde<input type="date" className={field+' block w-full'} value={draft.start} max={latestDate} onChange={e=>setDraft({...draft,start:e.target.value})}/></label>
                    <label className="min-w-0 text-[11px] text-white/65">Hasta<input type="date" className={field+' block w-full'} value={draft.end} max={latestDate} onChange={e=>setDraft({...draft,end:e.target.value})}/></label>
                </div>
                <button className={button+' disabled:opacity-40'} disabled={!valid} onClick={()=>apply(draft)}>Aplicar</button>
                <label className="inline-flex items-center gap-2 py-2 text-xs"><input type="checkbox" checked={compare} onChange={e=>setCompare(e.target.checked)}/> Comparar</label>
            </div>
            <p className="text-xs text-white/65">{full(range.start)} – {full(range.end)}{compare?' · Anterior: '+full(compareRange.start)+' – '+full(compareRange.end):''}</p>
            {!valid&&<p className="text-xs text-amber-200">Selecciona un periodo válido de hasta 366 días.</p>}
            {ranking.key===key&&!!ranking.report?.historicalCoverage?.days&&<p className="rounded-lg bg-amber-500/10 p-2 text-xs text-amber-100">Parte del periodo solo tiene cierres, sin detalle por producto. Las cifras no incluyen esos días.</p>}
            <div className="grid min-w-0 gap-3 md:grid-cols-[minmax(210px,0.8fr)_minmax(0,2fr)]">
                <aside className={panel+(selected?' hidden md:block':'')}>
                    <div className="relative"><Search size={16} className="absolute left-2 top-2.5 text-white/55"/><input aria-label="Buscar producto" placeholder="Buscar producto" className={field+' w-full pl-8'} value={query} onChange={e=>setQuery(e.target.value)}/></div>
                    <div className="mt-2 max-h-[55dvh] space-y-0.5 overflow-y-auto">
                        {ranking.key!==key?<p className="py-4 text-center text-xs text-white/65">Cargando productos…</p>:ranking.error?<button className={button} onClick={()=>setRetry(x=>x+1)}>Reintentar</button>:products.length===0?<p className="py-4 text-center text-xs text-white/65">No hay productos para esta selección.</p>:null}
                        {catalogError&&query&&<p className="text-xs text-amber-200">Catálogo no disponible; solo productos vendidos.</p>}
                        {products.map(product=><button type="button" key={product.articulo_id} onClick={()=>pick(product)} aria-pressed={id===product.articulo_id} className={'flex w-full min-w-0 items-center gap-2 rounded-lg px-2 py-2 text-left text-xs hover:bg-white/10 '+(id===product.articulo_id?'bg-sky-400/20':'')}>
                            <ProductRankingThumbnail src={thumbnails[product.articulo_id]} name={product.nombre_articulo}/><span className="min-w-0 flex-1 truncate">{product.nombre_articulo}</span><span className="shrink-0 tabular-nums text-white/70">{number(product.cantidad_total)} u</span><ChevronRight size={13}/>
                        </button>)}
                    </div>
                </aside>
                <section className={panel+(!selected?' hidden md:block':'')}>
                    {!selected?<p className="py-20 text-center text-sm text-white/65">Selecciona un producto</p>:<>
                        <button className="mb-3 inline-flex items-center gap-1 text-xs text-sky-200 md:hidden" onClick={()=>setSelected(null)}><ArrowLeft size={15}/> Productos</button>
                        <h2 className="mb-3 flex items-center gap-2 text-xl font-bold"><ProductRankingThumbnail src={thumbnails[selected.articulo_id]} name={selected.nombre_articulo}/>{selected.nombre_articulo}</h2>
                        {!s?detail.key===detailKey&&detail.error?<button className={button} onClick={()=>setRetry(x=>x+1)}>Error al cargar · Reintentar</button>:<p className="py-16 text-center text-sm text-white/65">Cargando estadísticas…</p>:<>
                            {!complete&&<p className="mb-3 text-xs text-amber-200">{s.historicalDays?'Detalle histórico incompleto.':'No hay días con tickets detallados en este periodo.'}</p>}
                            {detail.comparisonError&&<p className="mb-2 text-xs text-amber-200">Comparativa no disponible.</p>}
                            {compare&&p&&!comparisonComplete&&<p className="mb-2 text-xs text-amber-200">Comparativa sin cobertura completa; no se calculan variaciones.</p>}
                            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                                <Stat label="Unidades" value={s.days.length?number(s.units):'—'} change={comparisonComplete?delta(s.units,p!.units):null}/>
                                <Stat label="Facturación bruta" value={s.days.length?money(s.sales):'—'} change={comparisonComplete?delta(s.sales,p!.sales):null}/>
                                <Stat label="Precio medio" value={s.units>0?money(s.sales/s.units):'—'} change={comparisonComplete&&p!.units>0&&s.units>0?delta(s.sales/s.units,p!.sales/p!.units):null}/>
                                <Stat label="Tickets" value={s.days.length?number(s.tickets):'—'} change={comparisonComplete?delta(s.tickets,p!.tickets):null}/>
                            </div>
                            {comparisonComplete&&p&&<p className="mt-2 text-[11px] text-white/65">Anterior: {number(p.units)} u · {money(p.sales)} · {p.units>0?money(p.sales/p.units):'—'} / u · {number(p.tickets)} tickets</p>}
                            <div className="mt-4 flex items-center justify-between"><h3 className="text-sm font-bold">Evolución diaria</h3><div className="flex gap-1">{(['units','sales'] as const).map(m=><button key={m} className={button+(metric===m?' bg-white/15':'')} onClick={()=>setMetric(m)} aria-pressed={metric===m}>{m==='units'?'Unidades':'Importe'}</button>)}</div></div>
                            <Evolution series={s} comparison={p} range={range} compareRange={compareRange} metric={metric}/>
                            <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <div className={panel}><h3 className="mb-2 text-xs font-bold">Horas con más ventas</h3>{[...s.hours].sort((a,b)=>b[metric]-a[metric]).slice(0,5).map(h=><div key={h.hour} className="flex items-center justify-between gap-2 py-1 text-xs"><span>{String(h.hour).padStart(2,'0')}:00</span><span>{number(h.units)} u</span><span>{money(h.sales)}</span></div>)}</div>
                                <div className={panel}><h3 className="mb-2 text-xs font-bold">Rentabilidad</h3>{cost.id===id&&cost.variants?.length?<div className="space-y-1"><p className="text-xs text-white/65">Coste actual por preparación</p>{cost.variants.map(v=><div key={v.label} className="flex items-center justify-between gap-2 text-sm"><span>{v.label}</span><strong>{v.value===null?'—':money(v.value)}</strong></div>)}<p className="text-[11px] text-white/60">Ventas del artículo agrupadas; no se aplica un coste único.</p></div>:<p className="text-sm">Coste actual por unidad: <strong>{cost.id===id&&cost.value!==null?money(cost.value):'—'}</strong></p>}<p className="mt-2 text-[11px] text-white/60">Margen histórico no disponible sin costes y fiscalidad del periodo verificados.</p></div>
                            </div>
                            <button onClick={()=>{setShowTickets(v=>!v);setPage(0)}} className={button+' mt-3 w-full'}>{showTickets?'Ocultar tickets':'Ver tickets'}</button>
                            {showTickets&&<div className="mt-2 space-y-1">
                                <p className="text-[10px] text-white/55">Importe completo de cada ticket que contiene el producto.</p>
                                {tickets.key===ticketKey?tickets.rows.map(t=><div key={t.numero_documento} className="flex justify-between rounded bg-white/5 px-2 py-2 text-xs"><span>{short(t.fecha)} · {t.numero_documento}</span><strong>{money(t.total_documento)}</strong></div>):<p className="text-xs">Cargando tickets…</p>}
                                {tickets.key===ticketKey&&tickets.error&&<p className="text-xs text-rose-200">No se pudieron cargar los tickets.</p>}
                                {tickets.key===ticketKey&&!tickets.error&&tickets.rows.length===0&&<p className="text-xs text-white/60">No hay tickets.</p>}
                                {tickets.key===ticketKey&&tickets.more&&<button disabled={tickets.offset!==page} className={button+' w-full'} onClick={()=>setPage(n=>n+20)}>Ver más</button>}
                            </div>}
                        </>}
                    </>}
                </section>
            </div>
        </div>
    </Modal>;
}
