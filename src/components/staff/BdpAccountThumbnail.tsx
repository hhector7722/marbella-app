'use client'
import {ImageIcon} from 'lucide-react'
import type {MobileCatalogProduct} from '@/lib/staff/bdp-mobile-catalog'
import styles from './BdpOrderView.module.css'

export function BdpAccountThumbnail({product,quantity}:{product?:MobileCatalogProduct;quantity:number}){
 // eslint-disable-next-line @next/next/no-img-element -- original catalog asset, without carta zoom
 return <span className={styles.managePhoto} role="img" aria-label={quantity+' unidades'}>
   <span className={styles.managePhotoImage} aria-hidden="true">{product?.photo_url?<img className={styles.managePhotoAsset} src={product.photo_url} alt="" loading="eager" decoding="async"/>:<ImageIcon size={16}/>}</span>
   <span className={styles.manageQuantity} aria-hidden="true">{quantity}</span>
 </span>
}
