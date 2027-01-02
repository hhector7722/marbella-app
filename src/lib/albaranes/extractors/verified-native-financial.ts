import {nativePdfLayout} from './native-pdf-text.ts'
import {nativePdfPages} from './native-pdf-coordinate.ts'
import {parseSerhsNativeInvoice} from './serhs-native-invoice.ts'
import {parseAbrilNativeInvoice,parseFroneriNativeInvoice,parseSantAniolNativeInvoice} from './other-native-invoices.ts'
import {parseHieloNativeInvoice} from './hielo-native-invoice.ts'
import {parsePanabadNativeInvoice} from './panabad-native-invoice.ts'
import {parseSanilecNativeInvoice} from './sanilec-native-invoice.ts'
import type {VerifiedNativeFinancial} from './native-financial-types.ts'
export const NATIVE_FINANCIAL_SUPPLIERS=new Set([2,5,8,9,10,11,13])
export async function parseVerifiedNativeFinancial(bytes:Buffer,supplierId:number):Promise<VerifiedNativeFinancial>{
 switch(supplierId){
 case 2:return parsePanabadNativeInvoice(await nativePdfLayout(bytes))
 case 5:return parseAbrilNativeInvoice(await nativePdfLayout(bytes))
 case 8:return parseSerhsNativeInvoice(await nativePdfPages(bytes))
 case 9:return parseSanilecNativeInvoice(await nativePdfPages(bytes))
 case 10:return parseFroneriNativeInvoice(await nativePdfLayout(bytes))
 case 11:return parseSantAniolNativeInvoice(await nativePdfLayout(bytes),11)
 case 13:return parseHieloNativeInvoice(await nativePdfLayout(bytes))
 default:throw Error('native_supplier_profile_missing')
 }
}

