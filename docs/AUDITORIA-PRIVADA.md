# Auditoría privada de Marbella

- Master → Otros → Auditoría. El icono solo se ofrece al propietario en su cuenta real.
- La página y la descarga validan sesión y propietario en servidor, con el control de `Ver como` de `canReadCameraIncidents`.
- Auditoría diaria: archivo privado de PNG, una versión por jornada de Europe/Madrid. Estados separados para archivo no operativo y ausencia de informe.
- Archivo semanal visible en ambos formatos: lunes hasta hoy (Madrid), selector de fecha blanco y botones semanales compactos en una sola fila, con descarga discreta al extremo derecho, sin listado inferior. El fondo es continuo, sin tarjetas contenedoras en ninguna sección. En móvil el selector de secciones estilo Carta queda centrado y la imagen ocupa casi todo el ancho. En escritorio el PNG se alinea a la izquierda y se ajusta a la altura; la mitad derecha queda libre si no hay clips. El título del PNG contiene únicamente la fecha civil completa. La imagen se muestra sin tarjeta adicional y se amplía con ImageLightbox en modo imagen sin marco. El calendario permite consultar fechas anteriores.
- Grabaciones: tres bloques del piloto en pruebas, visor privado configurable y archivo de incidencias previo bajo sus mismos controles. No sube imágenes ni clips de la Reolink. No activa detección ni envía alertas.
- La integración no realiza llamadas adicionales al cargar el dashboard. Solo hace lecturas al abrir la página.

## Puesta en servicio (no realizada en la preparación)

1. Aplicar la migración del bucket privado después de revisar políticas vigentes. No publicarlo ni añadir políticas de lectura para el cliente.
2. Configurar en el servidor `AUDIT_PRIVATE_VIEWER_URL` con el visor Tailscale existente. Si falta, se ofrece la ruta protegida de Cámaras.
3. Tras generar y verificar el PNG real en la tarea de la mañana, reutilizar ese mismo archivo, desde un ejecutor autorizado con credenciales ya gestionadas:
   `node scripts/archive-daily-audit.ts AAAA-MM-DD /ruta/al/PNG/validado.png`.
   No guardar claves en el código ni enviarlas por chat. Si falla el archivado, no darlo por archivado; la entrega habitual del informe sigue.
4. Verificar que la cuenta propietaria puede leer y descargar y que anónimo, otro administrador y un estado de `Ver como` no pueden cargar ni la página ni el PNG. Verificar en navegador real móvil y escritorio. No iniciar los detectores como parte del despliegue.

## Mano de obra de la auditoría automática
La lectura firmada de la jornada anterior consulta el productor oficial de coste operativo, sin exponer desglose de trabajadores, usando el mismo protocolo y clave pública del feed diario. Si el coste o la venta neta conciliada no son verificables, se conserva la ausencia de cifra; si se utiliza estimación de nómina, se identifica como tal.
