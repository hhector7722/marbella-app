import { test } from "node:test";
import assert from "node:assert/strict";
import { findStaffResources, resolveStaffResources, staffResourceByTitle } from "./staff-resources.ts";
import { companyDocumentExcerpt } from "./company-document-excerpt.ts";

test("variantes de anulación recuperan el vídeo del menú de TPV", () => {
  for (const q of ["¿Cómo se hace una anulación?", "¿Cómo puedo cancelar un ticket?", "Necesito anular un cobro"]) {
    assert.match(findStaffResources(q)[0]?.href ?? "", /operacion\/abono.mp4$/);
  }
  assert.equal(resolveStaffResources("¿Y el vídeo?", ["Quiero anular un ticket"])[0]?.kind, "video");
  assert.deepEqual(resolveStaffResources("¿Y el vídeo?", ["Otra consulta"]), []);
});

test("el acceso a nóminas dirige al perfil propio sin identificadores de terceros", () => {
  assert.equal(findStaffResources("¿Dónde puedo ver mis nóminas?")[0]?.href,"/profile");
  assert.deepEqual(findStaffResources("¿Cuánto cobré en noviembre?"),[]);
  assert.equal(staffResourceByTitle("https://example.com"), undefined);
});

test("documentos de empresa usan el archivo original y solo se leen rutas del catálogo", async () => {
  assert.equal(findStaffResources("¿Dónde está el convenio?")[0]?.href,"/docs/convenio.pdf");
  assert.equal(await companyDocumentExcerpt("/docs/convenio.pdf","¿Dónde está el convenio?"),"");
  assert.equal(await companyDocumentExcerpt("/otro.pdf","consulta"),"");
  assert.match(await companyDocumentExcerpt("/docs/codigo_conducta.pdf","Organització"),/Página [12]:/);
});
