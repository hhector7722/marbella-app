export type BdpGridLayout = {
  columns:number; gap:number; rowHeight:number; photoHeight:number; controlsHeight:number
  infoHeight:number; nameSize:number; priceSize:number; dualPriceSize:number; nameLines:number
  visibleCount:number; fits:boolean
}

const clamp=(min:number,value:number,max:number)=>Math.min(max,Math.max(min,value))

/** Optimize complete visible cards, then maximize useful photo area.
 * The viewport is the product area, not the entire device screen.
 */
export function calculateBdpGrid(count:number,width:number,height:number,hasDual=false):BdpGridLayout {
  const n=Math.max(1,Math.floor(count))
  const w=Math.max(1,Math.floor(width)),h=Math.max(1,Math.floor(height))
  const maxColumns=Math.max(1,Math.min(6,Math.floor((w+6)/88)))
  const minColumns=Math.min(n===1?1:2,maxColumns)
  let best:BdpGridLayout|undefined
  let bestArea=-1
  for(let columns=minColumns;columns<=Math.min(maxColumns,Math.max(minColumns,n));columns++){
    const gap=columns>=4?4:8
    const cellWidth=Math.floor((w-(columns-1)*gap)/columns)
    if(cellWidth<82&&columns>1)continue
    const dense=cellWidth<108
    const controlsHeight=dense?24:28
    const nameSize=clamp(11,Math.floor(cellWidth/10),15)
    const priceSize=clamp(11,Math.floor(cellWidth/15),12)
    const dualPriceSize=11
    const nameLines=2
    const priceHeight=hasDual&&cellWidth<112?28:15
    const infoHeight=priceHeight+Math.ceil(nameSize*1.15*nameLines)+3
    const minHeight=controlsHeight+(dense?24:32)+infoHeight
    const idealHeight=Math.max(minHeight,Math.min(Math.round(cellWidth*.8),160)+infoHeight)
    const rows=Math.ceil(n/columns)
    const completeRows=Math.max(0,Math.floor((h+gap)/(minHeight+gap)))
    const shownRows=Math.max(1,Math.min(rows,completeRows))
    const rowHeight=clamp(minHeight,Math.floor((h-gap*(shownRows-1))/shownRows),idealHeight)
    const visibleCount=Math.min(count,Math.floor((h+gap)/(rowHeight+gap))*columns)
    const photoHeight=rowHeight-infoHeight
    const area=cellWidth*(photoHeight-controlsHeight)
    const next={columns,gap,rowHeight,photoHeight,controlsHeight,infoHeight,nameSize,priceSize,dualPriceSize,nameLines,visibleCount,fits:visibleCount>=count}
    if(!best||visibleCount>best.visibleCount||(visibleCount===best.visibleCount&&area>bestArea)){
      best=next;bestArea=area
    }
  }
  return best??{columns:1,gap:8,rowHeight:112,photoHeight:68,controlsHeight:28,infoHeight:44,nameSize:11,priceSize:11,dualPriceSize:11,nameLines:2,visibleCount:0,fits:false}
}
