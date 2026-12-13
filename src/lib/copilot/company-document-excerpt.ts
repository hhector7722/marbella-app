import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { COMPANY_DOCUMENTS } from "../company-documents.ts";
import { readChatPdf } from "./pdf-attachment.ts";

const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export async function companyDocumentExcerpt(href: string, question: string) {
  if (!Object.values(COMPANY_DOCUMENTS).some(doc => doc.path === href)) return "";
  if (/d[oó]nde|enlace|descarg|[aá]bre|adjunt|localiz|mu[eé]stra/i.test(question)) return "";
  const { text } = await readChatPdf(await readFile(join(process.cwd(), "public", href)), 500000);
  const ignored = new Set(["como","cuales","cual","dice","sobre","segun","convenio","colectivo","normas","codigo","conducta","para","tengo","puedo","internas","interna"]);
  const terms = normalize(question).match(/[a-z]{4,}/g)?.filter(term => !ignored.has(term)) ?? [];
  const passages = text.split(/\n\n/).flatMap(page => {
    const header = page.match(/^Página \d+:/)?.[0] ?? "";
    return (page.slice(header.length).match(/.{1,560}(?:\s|$)/gu) ?? []).map(body => ({
      header, body, score: terms.filter(term => normalize(body).includes(term)).length,
    }));
  });
  const result = passages.filter(p => p.score > 0).sort((a,b) => b.score-a.score)[0];
  return result ? result.header+" "+result.body.trim() : "";
}
