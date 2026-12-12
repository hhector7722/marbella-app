import { STAFF_MANUAL_ASSETS as assets, STAFF_TPV_MANUAL_VIDEOS } from "../staff-manuals.ts";
import { COMPANY_DOCUMENTS } from "../company-documents.ts";

type Resource = { title: string; href: string; kind: "video" | "image" | "document" | "section"; terms: RegExp };
const resources: Resource[] = [
  ...Object.entries(STAFF_TPV_MANUAL_VIDEOS).map(([label, video]) => ({
    title: video.title, href: video.src, kind: "video" as const,
    terms: new RegExp(({Anulaciones:"anulaci|anular|cancelar (?:un |el )?ticket|abonar (?:un |el )?ticket", Descuentos:"descuento", Cobros:"cobros? pendientes?", "Impresoras Tpv":"impresora"} as Record<string,string>)[label] ?? label, "i"),
  })),
  {title:"Convenio colectivo", href:COMPANY_DOCUMENTS.convenio.path, kind:"document", terms:/convenio/},
  {title:"Código de Conducta", href:COMPANY_DOCUMENTS.conducta.path, kind:"document", terms:/codigo de conducta|normas del bar|normativa interna/},
  {title:"Perfil → Documentos → Nóminas", href:"/profile", kind:"section", terms:/(?:mis |ver |donde .*|descargar )nominas?\b/},
  {title:"Perfil → Documentos → Contrato", href:"/profile", kind:"section", terms:/(?:mi |ver |donde .*|descargar )contrato\b/},
  {title:"Check List", href:assets.checkListPdf, kind:"document", terms:/check\s?list/},
  {title:"Limpieza Horno", href:assets.hornoLimpiezaPdf, kind:"document", terms:/limpi.*horno|horno.*limpi/},
  {title:"Funcionamiento Horno", href:assets.hornoFuncionamientoVideo, kind:"video", terms:/funcion.*horno|usar el horno|encender el horno/},
  {title:"Altavoces", href:assets.altavocesVideo, kind:"video", terms:/altavo|equipo de sonido/},
  {title:"Cuadro eléctrico", href:assets.cuadroElectricoImage, kind:"image", terms:/cuadro electrico/},
  {title:"Cambios lluvia", href:assets.cambiosLluviaImage, kind:"image", terms:/cambios.*lluvia|si llueve/},
  {title:"Manual de bebidas", href:assets.bebidasImage, kind:"image", terms:/manual de bebidas/},
];

export function findStaffResources(question: string) {
  const query = question.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
  return resources.filter(resource => resource.terms.test(query));
}

export function staffResourceByTitle(title: string) {
  return resources.find(resource => resource.title === title);
}
export const staffResourceTitles = resources.map(resource => resource.title);

export function resolveStaffResources(question: string, previous: string[]) {
  const matches = findStaffResources(question);
  if (matches.length) return matches;
  if (!/^(?:[¿¡]?\s*(?:y\s+)?(?:me lo (?:abres|enseñas)|(?:abre|muestra|enseña)(?:lo|me)?|d[oó]nde (?:est[aá]|lo veo)|el (?:v[ií]deo|documento|enlace)))[\s?.!¿]*(?:por favor)?[\s?.!]*$/i.test(question.trim())) return [];
  return previous.length ? findStaffResources(previous[previous.length-1]) : [];
}
