'use client'
import {ImageIcon} from 'lucide-react'
import {CartaMenuProductPhoto} from '@/components/carta/CartaMenuProductPhoto'
import type {MobileCatalogProduct} from '@/lib/staff/bdp-mobile-catalog'
import styles from './BdpOrderView.module.css'

export function BdpAccountThumbnail({product,quantity}:{product?:MobileCatalogProduct;quantity:number}){
 return <span className={styles.managePhoto} role="img" aria-label={quantity+' unidades'}>
   <span className={styles.managePhotoImage} aria-hidden="true">{product?.photo_url?<CartaMenuProductPhoto src={product.photo_url} alt="" squareLayout/>:<ImageIcon size={16}/>}</span>
   <span className={styles.manageQuantity} aria-hidden="true">{quantity}</span>
 </span>
}
