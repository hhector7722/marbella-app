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

### Permisos operativos y ventas del día

Los permisos de modificación se resuelven desde el fichaje real de entrada del día abierto, igual para todos los roles; master mantiene su excepción permanente. El plano refresca esta autorización y desactiva Ventas al terminar el turno. Las anulaciones, borrados pendientes y editores de comentario y suplemento no dependen de editar el plano. Las capacidades del agente son comunes a todos los operadores, conservando las condiciones del piloto cuando proceda.

El modal Ventas de Bdp reutiliza la vista de ventas en modo solo ventas. Consulta las RPC canónicas a través de `/api/staff/bdp/sales`: autentica y verifica el turno en cada petición, fija la fecha de Europe/Madrid en servidor y verifica que cada ticket solicitado sea de ese día. No concede permisos directos a tablas ni abre informes históricos, costes laborales o edición de cierres. Los comentarios pendientes pueden editarse, pero su envío sigue sujeto a que el agente anuncie soporte nativo; la igualdad de permisos no habilita comandos de protocolo no verificados.

### Envío desde varios dispositivos

Los móviles pueden registrar comandas de mesas distintas mientras hay otra en curso. Cada solicitud conserva su identificador y muestra «En cola» hasta que el agente de TPV1 la recoge por orden de entrada. BDP sigue procesando una sola operación a la vez. No se acepta una segunda operación pendiente en la misma mesa. Una petición que vence antes de ser recogida no se ejecuta; si un resultado queda incierto, el ejecutor se detiene hasta conciliarlo. No se reenvía nada automáticamente. El indicador Conexión solo indica que el agente responde, no que la comanda haya llegado a BDP.

### Adición a cuentas existentes

El ejecutor directo permite añadir productos a una cuenta que ya contiene packs sin suplementos económicos y comentarios ordinarios. Conserva íntegramente sus asociaciones y líneas modificadas, y verifica el incremento exacto de productos y total antes de confirmar. Los pagos, menús y packs con importes adicionales siguen requiriendo conciliación específica. Esta regla se aplica igual a cualquier usuario autorizado; se mantiene el requisito de fichaje vigente para el personal.

En el catálogo del comandero, pulsar la card añade una unidad. No se muestra un botón «Añadir»; cuando no hay unidades seleccionadas, la imagen ocupa centrada toda la superficie blanca. Tras añadir, se mantienen los controles de cantidad y la card sigue permitiendo añadir.

### Plano y anulaciones desde Bdp

El plano muestra el estado de la mesa a partir de la lectura de sala de BDP. El círculo del número es azul con una mesa cerrada, verde con una mesa abierta y rojo cuando lleva más de una hora abierta. La aplicación consulta solo el número de la mesa y su hora de apertura para pintar los círculos.

La bandeja inferior plegada es el único estado de vista previa y no tiene cabecera ni iconos; pulsarla abre directamente «Cuenta BDP», salvo su botón «Enviar». La cuenta reúne las líneas pendientes con solo el nombre en verde, primero, y las confirmadas en BDP, separadas por estado. Solo los pendientes se envían; la confirmación real invalida la lectura previa y solicita una nueva inspección si el modal sigue abierto. Las unidades registradas equivalentes (artículo, nombre nativo, precio unitario, detalles) se agrupan sin perder sus identificadores nativos. Los comentarios diferentes conservan filas independientes. Tanto en la bandeja como en la cuenta, solo las filas de varias unidades muestran precio unitario y total. El panel usa el degradado y relieve del widget Ventas de inicio, sin tarjetas individuales ni divisores de cabecera y pie. El total incluye el importe registrado más el pendiente. La cabecera incluye el comentario general a la izquierda de actualizar; las filas pendientes permiten abrir el editor de producto y seleccionar cuántas unidades reciben una modificación. Las miniaturas de la cuenta son cuadrados blancos redondeados, sin zoom, con cantidad en un indicador rojo; cada producto ocupa una sola fila con acciones compactas. Los bocadillos enteros no llevan marca y los medios empiezan por 1/2. Abrir una mesa añade una entrada al historial, de manera que volver o deslizar atrás devuelve al plano. Los límites de seguridad del ejecutor nativo siguen vigentes: si BDP no está disponible o no admite la combinación, el botón Enviar queda desactivado sin avisos de disponibilidad en la cuenta ni en la bandeja inferior; los resultados reales inciertos mantienen su tratamiento de conciliación. Las operaciones de gestión usan los identificadores nativos y no confunden cantidades pendientes con registradas.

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

### Clientes de BDP y preparación en TPV1

En el plano, Clientes ocupa la cuarta de cuatro filas equidistantes de la
tarjeta de mesas individuales (1–9). Abarca las tres columnas, usa el relieve y
contorno de Calculadora rápida y conserva el tamaño de la tarjeta y su suelo
gris continuo. El modal y la vista del iPad renderizan el mismo panel, con
buscador, tarjetas y fotos reales de los avisadores. Las tarjetas conservan
el acabado liso de la demo final al pasar el cursor: azul translúcido o verde,
con relieve en el borde y sin trama diagonal, también en reposo. Las tarjetas y la
cabecera de selección muestran el primer nombre; el buscador y el nombre
accesible conservan el nombre completo. Los avisadores mantienen su foto con
un círculo reducido. Listado y selector comparten el mismo fondo que Cuenta
BDP y los controles translúcidos de la demo. Ambos usan el directorio
real y el mismo permiso de propietario. El color y las miniaturas reflejan la
cuenta y la nota de BDP, no si el avisador físico se ha devuelto.

La preparación utiliza la cola serial existente y la autorización
del propietario. Usa un avisador del 1 al 40, o ninguno. Para cada ficha activa
con código 1–499, la mesa virtual estable es 500 más su código BDP. No se asigna
mesa fija a la ficha genérica «cliente de paso», a fichas inactivas ni a
códigos fuera del intervalo. La asignación usa el código en Ventas de BDP y
verifica mesa y ficha antes de guardar el avisador, sin escribir directamente
en la base de datos nativa. El agente no añade productos, envía a cocina
ni cobra. Solo acepta el aviso informativo de saldo del cliente elegido y
aquellos avisos de tarifa ya aplicada cuyo texto real se haya validado y
configurado en TPV1. Nunca elige tarifas, confirma cambios de precios o cobros,
ni cierra Ventas. Solo actúa desde Ventas con la pantalla sin artículos y sin
importe, sin mesa seleccionada o con la misma mesa y ficha ya seleccionadas.
El listado privado se sincroniza desde las fichas del BDP activo, incluidas
las no habituales e inactivas. Solo conserva el código, el nombre visible y
los dos indicadores de BDP; no transporta contactos, documentos fiscales ni
saldos. El agente independiente de lectura refresca la captura cada 10 minutos
sin reiniciar ni usar la sesión de ventas. La vinculación de mesa es separada:
una ficha sin vínculo no abre ninguna cuenta ni hereda número por el orden
del directorio. No se mueven documentos ni saldos de mesas anteriores.
