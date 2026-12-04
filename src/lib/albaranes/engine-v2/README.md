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
