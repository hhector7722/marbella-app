# Motor autónomo de albaranes v2 — primera fase (shadow)

Estado: experimental, no conectado al flujo de producción. No escribe compras, movimientos de stock, precios, propuestas ni facturas.

## Decisiones de implementación

- Orquestación por documento comercial, no por archivo o fila. El manifiesto de fuentes debe incluir todas las páginas originales, con hashes y orden.
- Distintos números de documento se separan. Una página sin identidad no se asigna por proximidad. Los documentos duplicados y las páginas aparentemente duplicadas no producen una nueva recepción.
- Mistral es la primera lectura. Una lectura alternativa puede completar campos ausentes si conserva la identidad y no contradice hechos observados. Las observaciones originales se conservan; los ajustes de cálculo no son evidencia original.
- Se reutilizan las funciones puras de validación aritmética, memoria versionada y conversión dimensional ya probadas. No se usa el orquestador antiguo ni se escribe en la cola antigua desde este motor.
- La recepción exige identidad, presentación reutilizable, conciliación y una planificación completa. El caso de cantidad física y número de cajas se reconcilia contra la presentación confirmada; nunca se multiplica una cantidad física por el contenido del envase otra vez.
- Las facturas clasificadas como tales son económicas en esta fase, no una segunda entrega. Falta certificar por proveedor las facturas que sirven simultáneamente como albarán y las entregas sin valoración.
- Una clave de identidad documental permite comprobar duplicados, pero la garantía de idempotencia requiere su imposición dentro de la transacción de escritura.

## Verificación

```bash
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/albaranes/engine-v2/engine.test.ts
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON scripts/albaranes/engine-v2-replay.mjs /ruta/privada/benchmark
```

El replay usa exclusivamente lecturas GET de Supabase y observaciones previamente guardadas. No utiliza los secretos en el repositorio ni realiza nuevas llamadas a modelos. Los informes detallados contienen datos operativos y permanecen fuera del repositorio.

Resultado verificado en Marbella Server con Node 22: 20/20 pruebas unitarias. Sobre 50 registros históricos, 2 agrupaban documentos de distintos números; 51 documentos planificados y 1 registro sin identidad suficiente. 12 planes de recepción (44 líneas), 6 planes económicos, 33 pendientes de recuperación. 155 de 194 líneas analizadas resultaron individualmente preparadas por el evaluador. No son confirmaciones de stock ni una estimación de exactitud independiente.

## Condiciones antes de activar

1. Integrar entrada y extractor por página, manifiesto persistente, recuperación automática acotada y reintentos durables; verificar identidad del emisor con evidencia independiente.
2. Resolver las colisiones de memoria con catálogo, SKU y presentación verificables; no convertir el histórico contradictorio en verdad.
3. Separar recepción física sin valoración de conciliación económica posterior; certificar tipos y políticas de proveedor.
4. Implementar escritura transaccional de documento completo mediante la frontera K4 y una identidad documental única, con pruebas de concurrencia, idempotencia y rollback. No simular provenance del pipeline anterior para saltarse su guardia.
5. Validar la autonomía con documentos completos, independientes y de todos los proveedores. No desplegar ni desactivar el motor anterior con la cobertura actual.

El objetivo es que la recuperación la ejecute el servicio, no el propietario. Los casos sin evidencia recuperable se conservan sin inventar cantidades, precios o IVA. Esta fase es un núcleo y una prueba real, no el reemplazo operativo completo.

## Segunda fase: recuperación contrastada (shadow-2)

- `recovery.ts` usa una segunda lectura ligada al mismo hash del original. Puede recuperar la interpretación de columnas y bases de IVA cuando se conservan emisor, número, fecha, identidad de filas, cantidades, importes de línea y total bruto. Rechaza conflictos y no altera los documentos que ya pasaron las validaciones.
- `presentation-evidence.ts` selecciona únicamente presentaciones existentes y reutilizables del mismo ingrediente. Diferencia unidades de cajas mediante sus cantidades impresas, la presentación conocida y la aritmética. No elige entre ingredientes contradictorios.
- El replay incorpora las relecturas guardadas en `focused-recovery-results/` y las observaciones Gemini existentes. Se han ejecutado 34 relecturas focalizadas con Mistral en los registros inicialmente bloqueados. Los originales, resultados y credenciales permanecen en el servidor privado.
- Verificación Node 22: 34/34 pruebas superadas. Replay: 51 documentos planificados, 19 preparados para stock (72 líneas), 6 económicos, 26 pendientes y un registro adicional sin identidad suficiente. En 194 líneas evaluadas, 165 listas individualmente. Dos documentos recuperados mediante la segunda lectura contrastada y cinco por la mejora de presentaciones. Son planes de prueba sin efectos económicos, no recepciones confirmadas.

Ejecutar todas las pruebas del núcleo:

```bash
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/albaranes/engine-v2/*.test.ts
```

Limitaciones vigentes: la autorización del emisor y ausencia de duplicados del replay son simuladas. El histórico contiene un registro de Sant Aniol asignado a Ametller y correspondencias confirmadas que se contradicen (arroz/pimiento, naranja/cebolla); no se ha modificado esa memoria. La recuperación no autoriza cantidades discrepantes ni albaranes sin valoración; falta resolver esas rutas y la escritura transaccional antes de activar el sistema nuevo. Las relecturas de un mismo modelo no equivalen a evidencia independiente certificada.

## Tercera fase: evidencia tabular y frontera transaccional

- `table-evidence.ts` contrasta el hash del documento, su referencia, emisor, SKU y cantidades de la tabla OCR original. El formato Prat Munné / Sant Aniol con NO FACTURACION y NO COBRAMOS produce un plan exclusivamente físico: no exporta precio normalizado ni autoriza un cambio de coste. Se bloquea también el registro erróneamente asignado a Ametller.
- El formato SERHS permite reconocer el cargo explícito SL de la tabla de IVA, separado de las líneas de mercancía, únicamente cuando las bases, cuotas y total coinciden. El cargo no es una entrada de stock.
- `scripts/albaranes/engine-v2/atomic-receipt.candidate.sql` es un candidato, NO una migración aplicada. Usa la función económica existente `apply_receipt_line_automated_v2` sin falsificar procedencia ni quitar sus guardias. Exige todas las líneas activas, hash y número de documento, remitente confirmado, evidencia live, ausencia de recepción parcial y ausencia de duplicados. Revierte el preview y cualquier fallo de una línea en subtransacciones PostgreSQL. El primer adaptador se limita a entregas email de una sola fuente con propuestas K4 ya autorizadas: no cubre aún materialización de propuestas v2, entregas sin valoración, facturas, documentos múltiples o captura manual. No es seguro activarlo simultáneamente con escritores antiguos que no compartan el bloqueo documental.
- Pruebas: 42/42 del motor TypeScript, 13/13 del candidato SQL en PostgreSQL embebido PGlite 0.6.1 con un doble del delegado K4. El doble simula escrituras en preview, fallos tras escribir, excepciones, duplicados, idempotencia, permisos y documentación incompleta. No son pruebas de integración con el K4 productivo.

```bash
node --experimental-strip-types --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --test src/lib/albaranes/engine-v2/*.test.ts
npm ci --prefix scripts/albaranes/engine-v2/sql-test --ignore-scripts --no-audit --no-fund
node scripts/albaranes/engine-v2/sql-test/atomic-receipt.test.mjs
```

Replay 50 registros, 51 documentos planificados: 18 planes de recepción valorada, 6 económicos ordinarios, 5 planes de recepción física sin precio y 3 planes económicos conciliados con cargo SL. Quedan 19 documentos sin resolver y 1 registro sin identidad suficiente. Las cinco entregas de agua suman 2.232 unidades en esta muestra histórica; no deben añadirse al stock actual. Los casos con correspondencias contradictorias no se han certificado como correctos automáticamente. No se ha modificado la base de producción. Las tablas OCR y observaciones privadas permanecen en el servidor.

Para el corte faltan las rutas durables conectadas a entrada real, materialización v2 y escritor físico sin valoración, pruebas integradas con K4, resolver conflictos restantes y validación independiente. No desplegar este PR como reemplazo completo.
