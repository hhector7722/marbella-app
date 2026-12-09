import { strict as assert } from "node:assert";
import { test } from "node:test";
import {
  resolveDates,
  resolveActivityDates,
  summarizeProductSales,
  calculateWorkedHours,
  toolEnabled,
  runKnowledgeTool,
} from "./knowledge-tools.ts";
import type { createClient } from "@/utils/supabase/server";
import { selectGroqTools } from "./groq-chat.ts";
import { KNOWLEDGE_TOOL_DEFS } from "./knowledge-tools.ts";

type Client = Awaited<ReturnType<typeof createClient>>;
const userId = "11111111-1111-4111-8111-111111111111";
const fernando = "22222222-2222-4222-8222-222222222222";
const today = "2026-10-26";

test("periodos exactos (semana anterior lunes-domingo)", () => {
  assert.deepEqual(resolveDates({periodo:"semana_pasada"}, today), {inicio:"2026-10-19",fin:"2026-10-25"});
  assert.deepEqual(resolveDates({periodo:"hoy"}, today), {inicio:today,fin:today});
  assert.deepEqual(resolveDates({periodo:"ayer"}, today), {inicio:"2026-10-25",fin:"2026-10-25"});
  assert.ok("error" in resolveDates({periodo:"rango",fecha_inicio:"2026-01-01",fecha_fin:"2026-10-26"}, today));
});

test("ventas: distingue 61 tickets de unidades de café y cortados", () => {
  const result=summarizeProductSales({
    summary:{count:61}, products:[
      {nombre_articulo:"Café con leche",cantidad_total:9,total_ingresos:15},
      {nombre_articulo:"Cortado",cantidad_total:8,total_ingresos:11},
      {nombre_articulo:"Coca Cola",cantidad_total:22,total_ingresos:44},
    ],
  },"cafes");
  assert.equal(result.unidades,17);
  assert.equal(result.total_tickets,61);
  assert.equal(result.importe_eur,26);
});

test("ventas: croissants incluye producto simple y de chocolate incluso si el usuario escribe plural", () => {
  const source = {
    summary: {count: 61},
    products: [
      {nombre_articulo:"Croissant",cantidad_total:5,total_ingresos:7.5},
      {nombre_articulo:"Croissant XOCO",cantidad_total:5,total_ingresos:9},
      {nombre_articulo:"Café con leche",cantidad_total:12,total_ingresos:20},
    ],
  };
  assert.equal(summarizeProductSales(source,"croissants").unidades,10);
  assert.equal(summarizeProductSales(source,"croissant").unidades,10);
  assert.equal(summarizeProductSales(source,"croissants").articulos_encontrados,2);
});

test("horas: suma intervalos cerrados y señala fichajes pendientes", () => {
  const hours=calculateWorkedHours([
    {clock_in:"2026-10-19T08:00:00Z",clock_out:"2026-10-19T16:00:00Z",total_hours:7.5},
    {clock_in:"2026-10-20T08:00:00Z",clock_out:"2026-10-20T12:00:00Z"},
    {clock_in:"2026-10-21T08:00:00Z",clock_out:null},
  ],"2026-10-19","2026-10-25");
  assert.equal(hours.horas_fichadas,11.5);
  assert.equal(hours.fichajes_sin_salida,1);
  assert.equal(hours.turnos_completos,2);
});

test("los permisos no dependen del prompt: ventas solo responsables", async () => {
  assert.equal(toolEnabled("staff","consultar_ventas_productos"),false);
  assert.equal(toolEnabled("manager","consultar_ventas_productos"),true);
  assert.equal(toolEnabled("staff","consultar_horas_trabajadas"),true);
  let called=false;
  const fake={rpc:async()=>{called=true;return {data:null,error:null}}} as unknown as Client;
  const result=await runKnowledgeTool("consultar_ventas_productos",
    {periodo:"hoy"},{supabase:fake,userId,role:"staff",today});
  assert.deepEqual(result,{error:"No tienes permiso para consultar esta información"});
  assert.equal(called,false);
});

test("selecciona herramientas para las tres preguntas reales",()=>{
  const cat=Object.values(KNOWLEDGE_TOOL_DEFS);
  assert.deepEqual(selectGroqTools("cuantos cafes llevamos vendidos hoy",cat).map(t=>t.function.name),["consultar_ventas_productos"]);
  assert.deepEqual(selectGroqTools("cuantas horas trabajo Fernando la semana pasada",cat).map(t=>t.function.name),["consultar_horas_trabajadas"]);
  assert.deepEqual(selectGroqTools("que lleva la sangria",cat).map(t=>t.function.name),["consultar_receta_detallada"]);
});

test("receta: recupera ingredientes verdaderos de las tablas, no una expansión vacía",async()=>{
  const calls:string[]=[];
  const fake = {
    from:(table:string)=>{
      calls.push(table);
      if(table==="recipes") return {select:()=>({ilike:()=>({limit:async()=>({data:[{id:"r1",name:"Sangria cava",elaboration:"Servir con hielo",presentation:"Jarra",photo_url:"https://example.test/list.jpg"}],error:null})})})};
      if(table==="recipe_ingredients") return {select:()=>({eq:()=>({limit:async()=>({data:[{ingredient_id:"i1",quantity_gross:100,quantity_net:95,unit:"ml"}],error:null})})})};
      if(table==="ingredients") return {select:()=>({in:async()=>({data:[{id:"i1",name:"Cava",unit:"ml"}],error:null})})};
      if(table==="recipe_subrecipes") return {select:()=>({eq:()=>({limit:async()=>({data:[],error:null})})})};
      throw new Error("Tabla no esperada "+table);
    },
  } as unknown as Client;
  const response=await runKnowledgeTool("consultar_receta_detallada",
    {nombre:"Sangria cava"},{supabase:fake,role:"staff",userId,today}) as {ingredientes:Array<{nombre:string,cantidad_bruta:number}>;imagen_detalle_url:string};
  assert.deepEqual(calls,["recipes","recipe_ingredients","ingredients","recipe_subrecipes"]);
  assert.equal(response.ingredientes[0].nombre,"Cava");
  assert.equal(response.ingredientes[0].cantidad_bruta,100);
  assert.equal(response.imagen_detalle_url,"https://example.test/list.jpg");
});

test("horas de Fernando: resuelve el nombre y consulta RPC por UUID",async()=>{
  let rpcArgs: Record<string,unknown> = {};
  const fake = {
    from:(table:string)=>{
      assert.equal(table,"profiles");
      return {select:()=>({limit:async()=>({data:[{id:fernando,first_name:"Fernando",last_name:"García"}],error:null})})};
    },
    rpc:async(_fn:string,args:Record<string,unknown>)=>{
      rpcArgs=args;
      return {data:[{clock_in:"2026-10-19T09:00:00Z",clock_out:"2026-10-19T17:00:00Z",total_hours:8}],error:null};
    },
  } as unknown as Client;
  const answer=await runKnowledgeTool("consultar_horas_trabajadas",
    {periodo:"semana_pasada",empleado:"Fernando"},
    {supabase:fake,role:"manager",userId,today}) as {empleado:string,horas_fichadas:number};
  assert.equal(rpcArgs.p_user_id,fernando);
  assert.equal(rpcArgs.p_fecha_inicio,"2026-10-19");
  assert.equal(answer.horas_fichadas,8);
});

test("un empleado no puede consultar los fichajes de Fernando",async()=>{
  let called=false;
  const fake = {
    from:(table:string)=>{
      assert.equal(table,"profiles");
      return {select:()=>({eq:()=>({single:async()=>({data:{first_name:"Julia",last_name:"V."},error:null})})})};
    },
    rpc:async()=>{called=true;return {data:[],error:null};},
  } as unknown as Client;
  const answer=await runKnowledgeTool("consultar_horas_trabajadas",
    {periodo:"semana_pasada",empleado:"Fernando"},
    {supabase:fake,role:"staff",userId,today});
  assert.deepEqual(answer,{error:"Sin permiso para consultar horas de otra persona"});
  assert.equal(called,false);
});

test("el fin de semana del calendario de Madrid incluye sábado y domingo, también en domingo", () => {
  assert.deepEqual(resolveActivityDates({periodo:"este_fin_de_semana"},"2026-11-13"),
    {inicio:"2026-11-14",fin:"2026-11-15"});
  assert.deepEqual(resolveActivityDates({periodo:"este_fin_de_semana"},"2026-11-15"),
    {inicio:"2026-11-14",fin:"2026-11-15"});
  assert.deepEqual(resolveActivityDates({periodo:"este_fin_de_semana",dia:"domingo"},"2026-11-13"),
    {inicio:"2026-11-15",fin:"2026-11-15"});
  assert.deepEqual(resolveActivityDates({periodo:"proximo_fin_de_semana"},"2026-11-13"),
    {inicio:"2026-11-21",fin:"2026-11-22"});
});

test("las preguntas de actividades del finde usan calendario y nunca reservas", () => {
  const available=Object.values(KNOWLEDGE_TOOL_DEFS);
  for (const question of ["qué actividades hay el finde", "eventos del fin de semana", "partidos del sábado", "qué hay en el pabellón"]) {
    assert.deepEqual(selectGroqTools(question,available).map(t=>t.function.name),
      ["consultar_actividades_horario"], question);
  }
  assert.equal(toolEnabled("staff","consultar_actividades_horario"),true);
});

test("el asistente consulta las mismas actividades de P1-P4 que /horario, no las reservas", async () => {
  const calls:Array<{method:string;args:unknown[]}>= [];
  const rows=[
    {activity_date:"2026-11-14",start_time:"10:00:00",end_time:"12:00:00",
      preferred_start_time:"pdf",preferred_end_time:"pdf",form_start_time:null,form_end_time:null,
      total_participants:40,activities:{name:"Torneo infantil",color:"#fff",active:true},
      activity_kinds:{icon:null},occurrence_venues:[{venues:{code:"P1",affects_bar:true}}],
      occurrence_groups:[]},
    {activity_date:"2026-11-14",start_time:"14:00:00",end_time:"16:00:00",
      preferred_start_time:"pdf",preferred_end_time:"pdf",form_start_time:null,form_end_time:null,
      total_participants:8,activities:{name:"Actividad fuera de barra",color:"#fff",active:true},
      activity_kinds:{icon:null},occurrence_venues:[{venues:{code:"P7",affects_bar:false}}],
      occurrence_groups:[]},
  ];
  const query={
    select:(...args:unknown[])=>{calls.push({method:"select",args});return query;},
    gte:(...args:unknown[])=>{calls.push({method:"gte",args});return query;},
    lte:(...args:unknown[])=>{calls.push({method:"lte",args});return query;},
    order:(...args:unknown[])=>{calls.push({method:"order",args});return query;},
    limit:(...args:unknown[])=>{calls.push({method:"limit",args});return Promise.resolve({data:rows,error:null});},
  };
  const fake={from:(table:string)=>{assert.equal(table,"activity_occurrences");return query;}} as unknown as Client;
  const response=await runKnowledgeTool("consultar_actividades_horario",
    {periodo:"este_fin_de_semana"}, {supabase:fake,role:"staff",userId,today:"2026-11-13"}) as
    {total_actividades:number;dias:Array<{fecha:string;actividades:Array<{nombre:string;pistas:string[]}>}>};
  assert.equal(response.total_actividades,1);
  assert.deepEqual(response.dias.map(d=>d.fecha),["2026-11-14","2026-11-15"]);
  assert.equal(response.dias[0].actividades[0].nombre,"Torneo infantil");
  assert.deepEqual(response.dias[0].actividades[0].pistas,["P1"]);
  assert.ok(calls.some(c=>c.method==="gte" && c.args[1]==="2026-11-14"));
  assert.ok(calls.some(c=>c.method==="lte" && c.args[1]==="2026-11-15"));
});
