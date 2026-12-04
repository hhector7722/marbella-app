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
