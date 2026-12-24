---
documento: RUNBOOK-AUDITORIA-DIARIA
clase: vivo
estado: vigente
capa: ingenieria
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-12-24
caducidad: 3 meses
---

# Auditoría diaria de Marbella

## Alcance

La tarea existente a las 08:00 Europe/Madrid debe generar el informe de la jornada anterior. El proceso de producción usa el servidor permanente `marbella-server`, un par Ed25519 nuevo cuyo secreto permanece en `/opt/marbella-audit/private/audit.pem`, y las funciones `audit-daily-data` y `audit-daily-archive` del proyecto Supabase `feqjbwxkelpgzsdiphei`. El bucket `owner-daily-audits` es privado.

El temporizador `marbella-daily-audit.timer` está **activo** en el servidor a las 08:00 Europe/Madrid y ejecuta la generación y el archivo. La tarea ChatGPT existente permanece **pausada** desde la prueba del 24/12/2026: no consiguió incorporar el PNG como imagen en el chat. No se debe declarar entrega completa ni reactivar esa tarea hasta comprobarla en una ejecución real.

## Ejecución y recuperación

En `marbella-server`, ejecutar `python3 /opt/marbella-audit/run-marbella-daily-audit.py` para ayer. Para recuperar un día pendiente dentro de la ventana permitida, añadir `YYYY-MM-DD` como argumento. El proceso comprueba los tickets, renderiza el PNG canónico, calcula SHA-256, lo envía a la función restringida y verifica la descarga del mismo objeto. Un informe ya archivado solo se acepta si tiene el mismo hash; nunca se reemplaza silenciosamente.

Confirmar en la salida `day`, `sha256`, `bytes` y `archive: created|existing`. Comprobar visualmente `/opt/marbella-audit/reports/YYYY-MM-DD.png` (1240×1754, 150 dpi). La URL de visualización temporal no sustituye un adjunto persistente en el chat.

Para verificar la programación del servidor: `systemctl show marbella-daily-audit.timer -p ActiveState -p NextElapseUSecRealtime`; para probar manualmente: `systemctl start marbella-daily-audit.service` y `systemctl show marbella-daily-audit.service -p Result -p ExecMainStatus`. Las unidades reproducibles están en `scripts/systemd/`.

Si falla el feed, el renderizado o el archivo, mantener la tarea pausada y revisar el código de respuesta y los registros de la función. No usar consultas SQL administrativas ni claves de servicio fuera de Supabase. Si falla solo la entrega, conservar el PNG y su hash, y reintentar la entrega del mismo objeto sin regenerarlo.

## Verificación del 24/12/2026

Se generaron y archivaron `2026-12-22.png` y `2026-12-23.png` con SHA-256 respectivamente `c6968d497d7f704e6850b18cdec60459703921cd8b21b6bb025b304866dc0b54` y `53a41812e6968906129114fa84e1bc3e59425efffd0c980b80b8209aeffaf4ef`. Una segunda ejecución devolvió `existing` para el día 23. La firma inválida obtuvo HTTP 403. La prueba de ChatGPT no mostró el PNG en el mensaje, por lo que la tarea quedó pausada.

Estos dos PNG respetan el tamaño y el diseño general, pero colocan el ticket medio en una tarjeta separada y omiten la conclusión de apertura. El ejecutor se corrigió después para futuros informes. Como el archivo es inmutable por defecto, no se sustituyeron los PNG ya verificados.

El temporizador quedó activo con próxima ejecución el 25/12/2026 a las 08:00 CET. Una ejecución manual de su servicio confirmó `Result=success`, `ExecMainStatus=0` y `archive=existing` para el día 23.
