export type BdpGridLayout = {
  columns:number; gap:number; rowHeight:number; photoHeight:number; controlsHeight:number; controlsGap:number
  infoHeight:number; nameSize:number; priceSize:number; dualPriceSize:number; nameLines:number
  visibleCount:number; fits:boolean
}

const clamp=(min:number,value:number,max:number)=>Math.min(max,Math.max(min,value))

/** Complete visible rows first, then largest useful image area.
 * The quantity controls have a dedicated row below the photo, never overlapping it.
 */
export function calculateBdpGrid(count:number,width:number,height:number,hasDual=false):BdpGridLayout {
  const n=Math.max(1,Math.floor(count))
  const w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  const maxColumns=Math.max(1,Math.min(6,Math.floor((w+6)/86)))
  const minColumns=Math.min(n===1?1:2,maxColumns)
  let best:BdpGridLayout|undefined
  let bestArea=-1
  for(let columns=minColumns;columns<=Math.min(maxColumns,Math.max(minColumns,n));columns++){
    const gap=columns>=4?5:8
    const cellWidth=Math.floor((w-(columns-1)*gap)/columns)
    if(cellWidth<82&&columns>1)continue
    const dense=cellWidth<108
    const controlsHeight=hasDual?(dense?38:42):(dense?18:20)
    const controlsGap=2
    const controlsSlot=controlsHeight+controlsGap
    const nameSize=clamp(11,Math.floor(cellWidth/9),14)
    const priceSize=dense?10:11
    const dualPriceSize=hasDual&&dense?10:11
    const nameLines=2
    const infoHeight=Math.ceil((nameSize-1)*1.15*nameLines)+Math.ceil((Math.max(priceSize,hasDual?dualPriceSize:priceSize)-2)*1.15)+3
    const minPhoto=dense?58:72
    const minHeight=infoHeight+controlsSlot+minPhoto
    const idealHeight=Math.max(minHeight,Math.min(Math.round(cellWidth),184)+infoHeight+controlsSlot)
    const rows=Math.ceil(n/columns)
    const completeRows=Math.max(0,Math.floor((h+gap)/(minHeight+gap)))
    const shownRows=Math.max(1,Math.min(rows,completeRows))
    const rowHeight=clamp(minHeight,Math.floor((h-gap*(shownRows-1))/shownRows),idealHeight)
    const visibleCount=Math.min(count,Math.floor((h+gap)/(rowHeight+gap))*columns)
    const photoHeight=rowHeight-infoHeight-controlsSlot
    const area=cellWidth*photoHeight
    const next={columns,gap,rowHeight,photoHeight,controlsHeight,controlsGap,infoHeight,nameSize,priceSize,dualPriceSize,nameLines,visibleCount,fits:visibleCount>=count}
    if(!best||visibleCount>best.visibleCount||(visibleCount===best.visibleCount&&area>bestArea)){
      best=next;bestArea=area
    }
  }
  return best??{columns:1,gap:8,rowHeight:hasDual?148:126,photoHeight:68,controlsHeight:hasDual?42:20,controlsGap:2,infoHeight:36,nameSize:11,priceSize:11,dualPriceSize:11,nameLines:2,visibleCount:0,fits:false}
}
