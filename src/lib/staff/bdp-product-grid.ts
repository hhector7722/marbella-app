export type BdpGridLayout = {
  columns:number; gap:number; rowHeight:number; photoHeight:number; controlsHeight:number; controlsGap:number
  infoHeight:number; nameSize:number; priceSize:number; dualPriceSize:number; nameLines:number
  visibleCount:number; fits:boolean
}

const clamp=(min:number,value:number,max:number)=>Math.min(max,Math.max(min,value))

/** One shared square tile for the adaptive and fixed layouts. */
function squareLayout(count:number,columns:number,gap:number,side:number,height:number,hasDual:boolean):BdpGridLayout {
  const dense=side<108
  const controlsHeight=Math.min(hasDual?(dense?38:42):clamp(18,Math.round(side*.36),42),Math.max(1,side-4))
  const controlsGap=side>=7?2:0
  const nameSize=clamp(11,Math.floor(side/9),14)
  const priceSize=dense?10:11
  const dualPriceSize=hasDual&&dense?10:11
  const nameLines=side<58?1:2
  const nameSlot=Math.ceil((nameSize-2)*1.15*nameLines)+5
  const infoHeight=Math.min(nameSlot,Math.max(0,side-controlsHeight-controlsGap-8))
  const photoHeight=Math.max(0,side-infoHeight-controlsHeight-controlsGap)
  const visibleCount=Math.min(count,Math.floor((height+gap)/(side+gap))*columns)
  return {columns,gap,rowHeight:side,photoHeight,controlsHeight,controlsGap,
    infoHeight,nameSize,priceSize,dualPriceSize,nameLines,visibleCount,fits:visibleCount>=count}
}

/** Fit every product first; of the complete grids pick the largest square. */
export function calculateBdpGrid(count:number,width:number,height:number,hasDual=false):BdpGridLayout {
  const n=Math.max(1,Math.floor(count)),w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  let best:BdpGridLayout|undefined
  for(let columns=1;columns<=Math.min(n,w);columns++){
    const rows=Math.ceil(n/columns)
    if(rows>h)continue
    const gap=Math.min(columns>=4?5:8,
      columns>1?Math.floor((w-columns)/(columns-1)):8,
      rows>1?Math.floor((h-rows)/(rows-1)):8)
    const side=Math.min(184,Math.floor((w-(columns-1)*gap)/columns),Math.floor((h-(rows-1)*gap)/rows))
    const candidate=squareLayout(count,columns,gap,side,h,hasDual)
    if(!best||side>best.rowHeight||(side===best.rowHeight&&columns>best.columns))best=candidate
  }
  return best??squareLayout(count,1,0,Math.min(w,h,54),h,hasDual)
}

/** Keep the specific 4×4 arrangement while the section has no more than 16 items. */
export function calculateBdpFourByFour(count:number,width:number,height:number):BdpGridLayout {
  const columns=4
  const w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  if(count>16||w<4||h<4)return calculateBdpGrid(count,w,h)
  const gap=Math.min(5,Math.floor((w-4)/3),Math.floor((h-4)/3))
  const side=Math.min(Math.floor((w-3*gap)/4),Math.floor((h-3*gap)/4))
  return squareLayout(count,columns,gap,side,h,false)
}
