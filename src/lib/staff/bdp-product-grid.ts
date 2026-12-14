export type BdpGridLayout = {
  columns:number; gap:number; rowHeight:number; photoHeight:number; controlsHeight:number; controlsGap:number
  infoHeight:number; nameSize:number; priceSize:number; dualPriceSize:number; nameLines:number
  visibleCount:number; fits:boolean
}

const clamp=(min:number,value:number,max:number)=>Math.min(max,Math.max(min,value))

/** One shared square tile for the adaptive and fixed layouts. */
function squareLayout(count:number,columns:number,gap:number,side:number,height:number,hasDual:boolean):BdpGridLayout {
  const dense=side<108
  const controlsHeight=Math.min(hasDual?(dense?38:42):(dense?18:20),Math.max(1,side-4))
  const controlsGap=side>=7?2:0
  const nameSize=clamp(11,Math.floor(side/9),14)
  const priceSize=dense?10:11
  const dualPriceSize=hasDual&&dense?10:11
  const nameLines=2
  const nameSlot=Math.ceil((nameSize-2)*1.15*nameLines)+5
  const infoHeight=Math.min(nameSlot,Math.max(0,side-controlsHeight-controlsGap-8))
  const photoHeight=Math.max(0,side-infoHeight-controlsHeight-controlsGap)
  const visibleCount=Math.min(count,Math.floor((height+gap)/(side+gap))*columns)
  return {columns,gap,rowHeight:side,photoHeight,controlsHeight,controlsGap,
    infoHeight,nameSize,priceSize,dualPriceSize,nameLines,visibleCount,fits:visibleCount>=count}
}

/** Pick the largest square after prioritizing complete visible rows. */
export function calculateBdpGrid(count:number,width:number,height:number,hasDual=false):BdpGridLayout {
  const n=Math.max(1,Math.floor(count)),w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  const minimum=hasDual?105:66
  const maxColumns=Math.max(1,Math.min(n,6,Math.floor((w+5)/(minimum+5))))
  const minColumns=Math.min(n===1?1:2,maxColumns)
  let best:BdpGridLayout|undefined
  for(let columns=minColumns;columns<=maxColumns;columns++){
    const gap=columns>=4?5:8
    const widthCap=Math.max(1,Math.min(184,Math.floor((w-(columns-1)*gap)/columns)))
    const rows=Math.ceil(n/columns)
    const heightCap=Math.floor((h-(rows-1)*gap)/rows)
    const side=clamp(Math.min(minimum,widthCap),heightCap,widthCap)
    const candidate=squareLayout(count,columns,gap,side,h,hasDual)
    if(!best||candidate.visibleCount>best.visibleCount||candidate.visibleCount===best.visibleCount&&side>best.rowHeight)best=candidate
  }
  return best??squareLayout(count,1,8,Math.min(184,w,h),h,hasDual)
}

/** The dedicated 4×4 sections use the same squares and never stretch them. */
export function calculateBdpFourByFour(count:number,width:number,height:number):BdpGridLayout {
  const columns=4,gap=5
  const sideForWidth=Math.max(1,Math.floor((width-3*gap)/4))
  const h=Math.max(1,Math.floor(height))
  const side=clamp(Math.min(sideForWidth,54),Math.floor((h-3*gap)/4),sideForWidth)
  return squareLayout(count,columns,gap,side,h,false)
}
