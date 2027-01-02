'use strict'
// Independent SELECT-only reconciliation of native line modifiers in production BDP.
const fs=require('node:fs'),vm=require('node:vm'),sql=require('mssql')
const source=fs.readFileSync('C:/Users/Pos/Desktop/AgenteBDP/index.js','utf8')
const match=source.match(/const config\s*=\s*(\{[\s\S]*?\n\});/)
if(!match)throw Error('SQL config absent')
const cfg=vm.runInNewContext('('+match[1]+')',Object.create(null),{timeout:200})
const mesa=Number(process.argv[2])
if(!Number.isSafeInteger(mesa)||mesa<1||mesa>9999)throw Error('Invalid table')
const join=' JOIN dbo.Comandas_Cabecera C ON C.Tipo=L.Tipo AND C.Salon_Barra=L.Salon_Barra AND C.Numero_Referencia=L.Numero_Referencia AND C.Terminal=L.Terminal WHERE C.Mesa=@mesa AND C.Salon_Barra=1 AND C.Tipo=1'
async function main(){
 const pool=await new sql.ConnectionPool({...cfg,requestTimeout:10000,connectionTimeout:7000}).connect()
 try{
  const q=(query)=>pool.request().input('mesa',sql.Int,mesa).query('SET LOCK_TIMEOUT 1500; '+query)
  const headers=(await q('SELECT Numero_Referencia AS reference,Terminal AS terminal,Total_Comanda AS total,Num_Comanda_Cocina AS kitchen, Codigo_Cliente AS customerCode FROM dbo.Comandas_Cabecera WHERE Mesa=@mesa AND Salon_Barra=1 AND Tipo=1')).recordset
  if(headers.length>1)throw Error('Ambiguous BDP table')
  const lines=(await q('SELECT L.Linea AS line,L.PLU AS plu,L.Descripcion AS name,L.Unidades AS qty,L.Precio AS price,L.Total_Linea AS total,L.Numero_Proporcion AS portion,L.Es_Proporcion AS isPortion,L.Uds_Impre_Cocina AS printed FROM dbo.Comandas_Lineas L'+join+' ORDER BY L.Linea')).recordset
  const notes=(await q('SELECT L.Linea_Comandas AS parent,L.Linea AS line,L.Codigo AS code,L.Descripcion AS name,L.Unidades AS qty,L.Tipo_Desglose AS kind,L.Linea_Desglose AS subline FROM dbo.Comandas_Comentarios L'+join+' ORDER BY 1,2')).recordset
  const extras=(await q('SELECT L.Linea_Comandas AS parent,L.Linea AS line,L.PLU AS plu,L.Descripcion AS name,L.Unidades AS qty,L.Precio AS price,L.Total_Linea AS total,L.Tipo_Desglose AS kind,L.Linea_Desglose AS subline FROM dbo.Comandas_Suplementos L'+join+' ORDER BY 1,2')).recordset
  const menus=(await q('SELECT L.Linea_Comanda AS parent,L.Linea AS line,L.PLU AS plu,L.Unidades AS qty,L.IndexGrupo AS groupIndex,L.Suplemento AS price FROM dbo.Comandas_Menus L'+join+' ORDER BY 1,2')).recordset
  const catalog=(await q('SELECT Codigo AS plu,Descripcion AS name,PVP1 AS price,PVP2 AS price2,PVP3 AS price3,PVP4 AS price4,PVP5 AS price5,Descripcion_Proporcion_1 AS whole,Descripcion_Proporcion_2 AS half,PVP1_Proporcion_2 AS halfPrice,PVP2_Proporcion_2 AS half2,PVP3_Proporcion_2 AS half3,PVP4_Proporcion_2 AS half4,PVP5_Proporcion_2 AS half5,Es_Activar_Proporcion_2 AS halfEnabled,Descripcion_Proporcion_3 AS third,PVP1_Proporcion_3 AS thirdPrice,PVP2_Proporcion_3 AS third2,PVP3_Proporcion_3 AS third3,PVP4_Proporcion_3 AS third4,PVP5_Proporcion_3 AS third5,Es_Activar_Proporcion_3 AS thirdEnabled,CodigoAsocMenu AS menu,CodigoAsocPack AS packCode,CodigoAsocFastFood AS fastfoodCode,Impresora_Aux AS printRoute FROM dbo.Articulos WHERE Codigo>0')).recordset
  const packs=(await q('SELECT L.Linea_Comanda AS parent,L.Linea AS line,L.PLU AS plu,L.Descripcion AS name,L.Unidades AS qty,L.Grupo AS groupIndex,L.Precio AS price,L.Suplemento AS supplement,L.SumarPrecio AS addPrice,L.Uds_Impre_Cocina AS printed FROM dbo.Comandas_Packs L'+join+' ORDER BY 1,2')).recordset
  const packOptions=(await q('SELECT Codigo AS packCode,Indice_Grupo AS groupIndex,Codigo_Articulo AS plu,Aplicar_Precio AS addPrice FROM dbo.DefinicionPacks_Lineas WHERE Codigo_Articulo>0')).recordset
  const paymentCount=Number((await q('SELECT COUNT(*) AS n FROM dbo.Comandas_Pagos L'+join)).recordset[0].n)
  const customers=mesa>500&&mesa<=999?(await q('SELECT Tipo_Precio AS tier FROM dbo.Clientes WHERE Codigo=@mesa-500 AND ISNULL(Cliente_Inactivo,0)=0')).recordset:[]
  const habitualTier=customers.length===1?Number(customers[0].tier):null
  console.log(JSON.stringify({mesa,headers,lines,notes,extras,menus,packs,packOptions,catalog,paymentCount,habitualTier}))
 }finally{await pool.close()}
}
main().catch(e=>{console.error('NATIVE_SNAPSHOT_FAILED',e.message);process.exitCode=1})
