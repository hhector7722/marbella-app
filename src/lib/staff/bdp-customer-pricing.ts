export type BdpCustomerPriceRow = number[]
export type BdpCustomerPriceSnapshot = { customers: Record<string,number>; products: Record<string,BdpCustomerPriceRow> }
export function parseCustomerPriceSnapshot(value:unknown):BdpCustomerPriceSnapshot|null{
  if(!value||typeof value!=='object'||Array.isArray(value))return null
  const p=value as Record<string,unknown>
  if(Object.keys(p).sort().join(',')!=='customers,products'||!p.customers||!p.products||typeof p.customers!=='object'||typeof p.products!=='object'||Array.isArray(p.customers)||Array.isArray(p.products))return null
  const customers=Object.entries(p.customers),products=Object.entries(p.products)
  if(!customers.length||customers.length>499||!products.length||products.length>1500)return null
  if(customers.some(([k,v])=>!/^[1-9][0-9]{0,2}$/.test(k)||Number(k)>499||!Number.isInteger(v)||Number(v)<1||Number(v)>5))return null
  if(products.some(([k,v])=>!/^[1-9][0-9]{0,5}$/.test(k)||!Array.isArray(v)||(v.length!==10&&!(k==='21'&&v.length===15))||v.some(x=>typeof x!=='number'||!Number.isFinite(x)||x<0||x>100000)))return null
  return value as BdpCustomerPriceSnapshot
}
export function customerArticlePrice(prices:BdpCustomerPriceSnapshot,tier:number,plu:number,half:boolean|'jamon'=false):number|null{
  if(!Number.isInteger(tier)||tier<1||tier>5||half==='jamon'&&plu!==21)return null
  const price=prices.products[plu]?.[(half==='jamon'?10:half?5:0)+tier-1]
  return Number.isFinite(price)&&price>=0?price:null
}
