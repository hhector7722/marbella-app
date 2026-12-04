---
documento: INTEGRACION-BDP-TPV
clase: vivo
estado: vigente
capa: ingenieria
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-07-29
caducidad: 6 meses
supersede: context/ARQUITECTURA_SYNC_KDS.md
---

# INTEGRACIÓN · Punto de venta

Cómo llega a Marbella lo que ocurre en el punto de venta. Alimenta el radar de sala y la pantalla de cocina.

**BDP conserva la autoridad sobre ventas y comandas.** La telemetría se obtiene por lectura. En el piloto de «Bdp», Marbella envía operaciones al agente de TPV1 y BDP las ejecuta mediante su protocolo nativo. La escritura directa a su base de datos queda fuera de esta integración.

| Rol | Ubicación |
|-----|-----------|
| Radar (lectura acumulativa `estado_sala`) | `src/components/dashboards/RadarSala.tsx` |
| KDS (deltas `kds_order_lines`) | `src/components/kds/KDSView.tsx`, hook `src/hooks/useKDS.ts` |
| Fechas del punto de venta (sin desfase de zona) | `src/utils/date-utils.ts` — `parseTPVDate` para su JSON; `parseDBDate` para marcas de Supabase |
| Receptor HTTP (escritura en `estado_sala`) | [`integrations/gateway/server.js`](../../../integrations/gateway/server.js) |
| Extractor en el equipo del punto de venta | [`integrations/tpv-bridge/index.js`](../../../integrations/tpv-bridge/index.js) |

Procedimiento de despliegue: [operacion/RUNBOOK-BDP-VENTAS](../operacion/RUNBOOK-BDP-VENTAS.md). Esquema del sistema ajeno: [`reference/legacy-bdp/`](../../../reference/legacy-bdp/README.md).

### Plano y anulaciones desde Bdp

El plano muestra el estado de la mesa a partir de la lectura de sala de BDP. El círculo del número es azul con una mesa cerrada, verde con una mesa abierta y rojo cuando lleva más de una hora abierta. La aplicación consulta solo el número de la mesa y su hora de apertura para pintar los círculos.

La bandeja inferior pone primero los productos pendientes de enviar, en verde, y continúa con las líneas registradas en BDP. Plegada, no tiene cabecera ni iconos: se despliega al pulsar en cualquier punto salvo el botón «Enviar». En una mesa sin productos no muestra unidades ni importe cero. Al desplegarla se mantienen los accesos a la gestión de la cuenta y a las observaciones generales. Tanto en la bandeja como en la cuenta, una fila de varias unidades muestra el precio unitario y el total de línea en dos columnas; una fila de una unidad solo muestra el total de línea. «Cuenta BDP» permite actualizar la lectura desde la cabecera y muestra el total en el pie. Su panel, cabecera, pie y tarjetas de productos comparten las reglas de acabado azul satinado del modal de horario abierto desde el widget, sin modificar su geometría ni sus operaciones. Las líneas unitarias equivalentes se agrupan visualmente. El agente puede anular una unidad registrada por separado o todas las del grupo con el mismo motivo.

Los usuarios con permiso operativo en Bdp pueden solicitar una anulación de línea o de cuenta, con motivo, cuando TPV1 anuncia esas capacidades. El agente comprueba que la cuenta coincide con la inspección y concilia el saldo y la auditoría de BDP antes de confirmar. Las cuentas con pagos y las líneas que BDP no permite identificar de forma inequívoca requieren revisión en TPV1. Una respuesta incierta requiere conciliación antes de repetir la operación.

## Flujo de datos

1. **TPV (MSSQL)** → extractor periódico → JSON → **receptor** (DuckDNS/Express) → `POST` telemetría.
2. **Supabase** `estado_sala` (`id = 1`, `radiografia_completa` JSONB) actualizado por service role.
3. **Trigger** `trg_update_kds_on_sala_change` → `fn_trg_process_kds_from_sala` → `fn_calculate_and_insert_delta` → `fncalcdelta` (reconcilia objetivo TPV con líneas KDS y aplica deltas).
4. **Frontend** suscribe Realtime a `estado_sala`, `kds_orders`, `kds_order_lines`.

### Anulaciones visibles en cocina

- **`fncalcdelta`** construye el mapa objetivo (solo artículos con `envia_a_kds` efectivo) a partir de `productos` y lo compara con un **FULL OUTER JOIN** frente a los conteos de líneas **no canceladas** por `(articulo_id, notas)` en comandas activas del mismo `id_ticket`. Así se cancelan líneas cuando el TPV deja de enviar un artículo, baja unidades o envía `productos: []`.
- **`fn_trg_process_kds_from_sala`** recorre `NEW.radiografia_completa` y, además, para cada `id_ticket` que figura en `OLD.radiografia_completa` pero **no** en `NEW` (mesa vacía / ticket fuera del POST), llama al delta con `productos` vacío para marcar `pendiente` → `cancelado` sin pasar `kds_orders` a `completada` (el cierre sigue siendo manual en cocina).
- **Limitación (abono sobre mesa ya cerrada)**: la telemetría del extractor solo incluye comandas abiertas y un subconjunto de documentos. Si el abono no genera filas en ese payload, Supabase no recibe el evento; habría que ampliar la consulta MSSQL o el envío (ver nota en [`integrations/tpv-bridge/index.js`](../../../integrations/tpv-bridge/index.js)).

## SQL versionado

Definición exportada y mantenida en Git:

- [`supabase/migrations/20260408120000_kds_estado_sala_pipeline_snapshot.sql`](../../../supabase/migrations/20260408120000_kds_estado_sala_pipeline_snapshot.sql)
- Reconciliación de anulaciones y tickets solo en OLD: [`supabase/migrations/20260417120000_kds_reconcile_cancellations_and_old_tickets.sql`](../../../supabase/migrations/20260417120000_kds_reconcile_cancellations_and_old_tickets.sql)
- Fix `FULL OUTER JOIN` hashable en `fncalcdelta` (evitar `IS NOT DISTINCT FROM` en el `ON`): [`supabase/migrations/20260418120000_kds_fncalcdelta_full_join_hashable.sql`](../../../supabase/migrations/20260418120000_kds_fncalcdelta_full_join_hashable.sql)

Si el esquema en el dashboard diverge, volver a exportar funciones/trigger con `pg_get_functiondef` / `pg_get_triggerdef` o la herramienta SQL del proyecto Supabase y actualizar esa migración o añadir una nueva encima.

## Reglas de depuración

- **Sala duplicada**: revisar deduplicación por mesa en `RadarSala` (`processData` / `Map`).
- **KDS falta o duplica**: revisar `fncalcdelta` y datos en `radiografia_completa`; filtrado por artículo/departamento (`envia_a_kds`) vive en catálogo BDP en Supabase, no en el front.
- **Anulación no llega a cocina**: comprobar que el JSON refleja la baja; si el ticket desaparece del array, debe ejecutarse el paso OLD→NEW con `productos []` (migración anterior).
