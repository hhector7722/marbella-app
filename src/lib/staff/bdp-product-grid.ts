export type BdpGridLayout = {
  columns:number; gap:number; tileSize:number; rowHeight:number; photoHeight:number; controlsHeight:number; controlsGap:number
  infoHeight:number; nameSize:number; priceSize:number; dualPriceSize:number; nameLines:number
  visibleCount:number; fits:boolean
}

const clamp=(min:number,value:number,max:number)=>Math.min(max,Math.max(min,value))

function caption(side:number) {
  const nameSize=clamp(11,Math.floor(side/9),14)
  const nameLines=side<58?1:2
  return {nameSize,nameLines,infoHeight:Math.ceil((nameSize-2)*1.15*nameLines)+5}
}

/** The largest square whose separate caption also fits in each row. */
function fitSide(columns:number,rows:number,gap:number,width:number,height:number) {
  let lo=1
  let hi=Math.min(Math.floor((width-(columns-1)*gap)/columns),Math.floor((height-(rows-1)*gap)/rows))
  while(lo<=hi){
    const mid=Math.floor((lo+hi)/2)
    if(rows*(mid+caption(mid).infoHeight)+(rows-1)*gap<=height)lo=mid+1
    else hi=mid-1
  }
  return hi
}

function squareLayout(count:number,columns:number,gap:number,side:number,height:number,hasDual:boolean):BdpGridLayout {
  const dense=side<108
  const controlsHeight=Math.min(hasDual?(dense?38:42):clamp(18,Math.round(side*.36),42),Math.max(1,side-4))
  const controlsGap=side>=7?2:0
  const {nameSize,nameLines,infoHeight}=caption(side)
  const priceSize=dense?10:11
  const dualPriceSize=hasDual&&dense?10:11
  const photoHeight=Math.max(0,side-controlsHeight-controlsGap)
  const rowHeight=side+infoHeight
  const visibleCount=Math.min(count,Math.floor((height+gap)/(rowHeight+gap))*columns)
  return {columns,gap,tileSize:side,rowHeight,photoHeight,controlsHeight,controlsGap,
    infoHeight,nameSize,priceSize,dualPriceSize,nameLines,visibleCount,fits:visibleCount>=count}
}

/** At least three columns. Pick the largest square without hiding any product. */
export function calculateBdpGrid(count:number,width:number,height:number,hasDual=false):BdpGridLayout {
  const n=Math.max(1,Math.floor(count)),w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  let best:BdpGridLayout|undefined
  for(let columns=3;columns<=Math.min(Math.max(3,n),w);columns++){
    const rows=Math.ceil(n/columns)
    if(rows>h)continue
    const gap=Math.min(columns>=4?5:8,
      Math.floor((w-columns)/(columns-1)),
      rows>1?Math.floor((h-rows)/(rows-1)):8)
    const side=fitSide(columns,rows,gap,w,h)
    if(side<1)continue
    const candidate=squareLayout(count,columns,gap,side,h,hasDual)
    const occupied=rows*candidate.rowHeight+(rows-1)*gap
    const bestOccupied=best?Math.ceil(n/best.columns)*best.rowHeight+(Math.ceil(n/best.columns)-1)*best.gap:0
    if(!best||side>best.tileSize||(side===best.tileSize&&occupied>bestOccupied))best=candidate
  }
  return best??squareLayout(count,3,0,Math.max(1,Math.floor(w/3)),h,hasDual)
}

/** Keep four rows for the named sections, but never hide products above capacity. */
export function calculateBdpFourRowGrid(count:number,width:number,height:number,columns:3|4=4):BdpGridLayout {
  const w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  if(count>4*columns||w<columns||h<4)return calculateBdpGrid(count,w,h)
  const gap=Math.min(columns===4?5:8,Math.floor((w-columns)/(columns-1)),Math.floor((h-4)/3))
  const side=fitSide(columns,4,gap,w,h)
  return side>0?squareLayout(count,columns,gap,side,h,false):calculateBdpGrid(count,w,h)
}
