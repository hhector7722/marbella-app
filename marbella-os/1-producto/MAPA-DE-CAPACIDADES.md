---
documento: MAPA-DE-CAPACIDADES
clase: vivo
estado: vigente
capa: producto
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-10-07
caducidad: 3 meses
supersede: —
---

# MAPA DE CAPACIDADES

Catálogo de los dominios funcionales de Marbella. Es el índice funcional del producto: qué sabe hacer, para quién, con qué superficies y en qué estado.

Cómo leer el estado de una capacidad:

- **Consolidada** — funciona, se usa a diario y sus reglas son estables.
- **En movimiento** — funciona, pero sus reglas o su implementación están cambiando.
- **Frágil** — funciona con condiciones; tiene deuda conocida registrada en [DEUDA](../5-estado/DEUDA.md).
- **Tolerada** — se mantiene sin invertir en ella; candidata a retirarse.

La columna **Especificación** enlaza al documento de `capacidades/` cuando existe. Un hueco es honesto: [CANON §8](../CANON.md#8-ciclo-de-vida) prefiere un catálogo con huecos declarados a documentos vacíos. Las especificaciones se escriben cuando se va a intervenir en la capacidad.

## Navegación transversal

### Búsqueda global

Encontrar funciones y datos operativos desde la cabecera sin abandonar la pantalla actual antes de elegir un resultado.

- **Actores**: toda persona autenticada, según su identidad efectiva y sus permisos existentes.
- **Superficies**: disparador compacto de cabecera y Modal de búsqueda.
- **Alcance inicial**: funciones, ingredientes, recetas, proveedores, plantilla y albaranes. Los resultados de entidad abren su ficha; los de función abren la pantalla o modal existente.
- **Reglas propias**: la búsqueda remota se limita antes de devolver resultados; los albaranes solo se consultan al solicitarlo. El modo «Ver como» usa el usuario efectivo. La búsqueda no ejecuta operaciones de negocio. Un fallo de red deja disponibles los accesos locales permitidos.
- **Estado**: en movimiento.
- **Especificación**: pendiente.

---

## Núcleo operativo

Capacidades de las que depende que el negocio siga abierto. Su indisponibilidad para el servicio.

### Asistencia y jornada

Registrar quién trabaja, cuándo y cuánto. Es la capacidad más sensible del producto: alimenta el coste laboral y afecta directamente a la retribución de las personas.

- **Actores**: persona en turno, responsable de operación, responsable del negocio.
- **Superficies**: panel de equipo (fichaje), historial de horas propio, registros del equipo, calendario mensual, editor de día, hoja de jornada impresa.
- **Reglas propias**: semana de lunes a domingo; jornada fija para casos concretos; distinción entre horas ordinarias y extras; tipos de ausencia con etiquetas propias. El aviso del campo de visión de la cámara se muestra en el mismo modal de confirmar entrada hasta que esa persona confirma con éxito su primer fichaje de entrada; cancelar no lo marca como leído. En Perfil → Documentos → Comunicados se abre el mismo aviso como Modal de la app, no en una pestaña nueva.
- **Estado**: en movimiento. Su motor de cálculo se rehízo por completo y su interfaz se está unificando.
- **Gobernada por**: [ADR-0001](../4-decisiones/ADR-0001-hours-engine-productor-unico.md), [ADR-0011](../4-decisiones/ADR-0011-proyeccion-diaria-hija-y-carry-out.md), [contrato de proyección](../3-ingenieria/contratos/PROYECCION-v2.md).
- **Especificación**: pendiente.

### Caja y tesorería

Cuadrar el efectivo del día y trazar cada movimiento de dinero.

- **Actores**: responsable de operación, responsable del negocio.
- **Superficies**: cierre de caja, historial de cierres, último cierre en el mosaico del master, movimientos de tesorería, arqueo y cambio de cajas, libro mayor.
- **Reglas propias**: efectivo esperado a partir de ventas, tarjeta y pendiente; descuadre visible y nunca ajustado en silencio; el cambio entre cajas genera dos apuntes cruzados; recuento por denominación.
- **Estado**: consolidada, con un punto frágil conocido en el cálculo del esperado cuando los datos del papel y los del terminal no concuerdan.
- **Especificación**: pendiente.

### Venta y sala

Entender lo que se está vendiendo, en vivo y en histórico.

- **Actores**: responsable de operación, responsable del negocio.
- **Superficies**: radar de sala en tiempo real, ventas por ticket, por producto y por tramo horario; acceso Bdp en el panel staff sujeto a los permisos de [ACTORES-Y-ROLES](ACTORES-Y-ROLES.md).
- **Reglas propias**: el terminal de venta es el origen del dato y ejecuta las anulaciones solicitadas desde Bdp por usuarios autorizados. El plano indica el estado de cada mesa con el círculo azul para cerrada, verde para abierta y rojo después de una hora abierta. Los documentos que no son venta se excluyen de todo cálculo. El día de negocio no coincide con el día natural.
- **Estado**: consolidada.
- **Gobernada por**: [integración con el terminal de venta](../3-ingenieria/integraciones/BDP-TPV.md).
- **Especificación**: pendiente.

### Cocina

Mostrar a cocina qué hay que preparar, en orden y con urgencia visible.

- **Actores**: persona en turno (cocina).
- **Superficies**: pantalla de cocina.
- **Reglas propias**: solo el día en curso; agrupación en tandas por antigüedad; las cancelaciones se muestran, no se ocultan; el color indica tiempo de espera; el cierre de una comanda es manual.
- **Estado**: consolidada.
- **Gobernada por**: [integración con el terminal de venta](../3-ingenieria/integraciones/BDP-TPV.md).
- **Especificación**: pendiente.

---

## Gestión del negocio

### Coste laboral y nóminas

Saber lo que cuesta el personal, por día y por persona.

- **Actores**: responsable del negocio.
- **Superficies**: coste laboral diario, horas extras, documentos de nómina en el perfil.
- **Reglas propias**: el coste ordinario procede del resumen mensual de la gestoría, no de una tarifa estimada; el coste extra procede del motor de coste; sin fichaje no hay coste; el porcentaje sobre ventas es un indicador vigilado.
- **Estado**: en movimiento.
- **Gobernada por**: [dominio de coste laboral](../3-ingenieria/dominio/COSTE-LABORAL.md), [integración de nóminas](../3-ingenieria/integraciones/NOMINAS.md).
- **Especificación**: pendiente.

### Compras y albaranes

Recibir mercancía, saber lo que cuesta y detectar cuándo sube.

- **Actores**: responsable de operación, persona en turno con responsabilidad de recepción.
- **Superficies**: escáner de albarán, revisión de excepciones, histórico de albaranes, precios de albarán, pedido a proveedor, proveedores y **Control compras** (`/dashboard/control-compras`, acceso en «Otros» de Admin y Master).
- **Reglas propias**: el albarán es el documento de referencia; el artículo del proveedor se aprende una vez y se recuerda; una línea segura puede recibirse automáticamente a través de K4 y las demás se muestran como excepciones; el precio de un ingrediente se puede bloquear frente a actualizaciones; una subida relevante se avisa; un pedido a proveedor ya tramitado ese día se avisa sin bloquear; una línea resuelta o sin coincidencia se revisa con la revisión de compra. Control compras analiza confirmaciones económicas e histórico canónico de precios, detecta variaciones y cantidades atípicas y muestra líneas que necesitan revisión sin producir nuevos hechos económicos. Para completar una línea reutiliza la revisión y confirmación K4; el acceso de gestión requiere manager/admin.
- **Estado**: consolidada.
- **Gobernada por**: [dominio de precios y compras](../3-ingenieria/dominio/PRECIOS-Y-COMPRAS.md).
- **Especificación**: pendiente.

### Inventario

Saber qué hay, qué se ha ido y por qué.

- **Actores**: cualquier persona autenticada (captura del recuento); responsable de operación (certificación del recuento).
- **Superficies**: menú Stock del panel staff (Proveedores e Inventario), inventario, historial de movimientos por ingrediente, mermas y reposición visual de neveras (`/dashboard/inventory/reposition`).
- **Reglas propias**: todo cambio de stock deja rastro con su origen; las correcciones son movimientos, no ediciones; cualquier persona puede contar y guardar, pero solo gerencia certifica y produce el movimiento de stock ([ADR-0019](../4-decisiones/ADR-0019-inventario-captura-y-certificacion.md)). Al guardar el recuento conjunto de Barra y Cámara, cada campo vacío equivale a cero, incluidos los productos sin cantidades en ambas ubicaciones. Solo se solicita confirmación adicional si una o ambas ubicaciones están completamente vacías. El borrador permite confirmar cada producto por ubicación de forma independiente, con cantidad física y hora del servidor. Editar o recontar invalida esa confirmación. En Barra se muestran las ventas unitarias posteriores a su confirmación, por fecha real del ticket BDP; las ventas no descuentan Cámara ni una Barra aún sin confirmar. Al guardar globalmente se conservan las cantidades originales y las referencias temporales; una ubicación no confirmada toma la hora de guardado. Stock 2.0 y su historial usan la misma referencia temporal para las ventas, sin duplicar movimientos. Los demás movimientos conservan el corte global: durante el recuento deben evitarse o controlarse manualmente las reposiciones, compras, mermas y consumos que no estén localizados. La captura y el vaciado del borrador son atómicos y se rechaza un guardado si otro dispositivo cambió cantidades. Los tickets de mesas abiertas no se descuentan hasta que BDP los registra como venta. La reposición visual es un piloto privado, accesible exclusivamente a `hhector7722@gmail.com`: esta cuenta configura producto, zona y capacidad, escanea y confirma la cifra visible antes de calcular faltantes. Una posición cenital puede representar cuatro latas apiladas, mientras que una posición de la nevera de botellas representa una sola botella. El multiplicador se guarda por zona y convierte los círculos detectados en unidades estimadas; no certifica latas ocultas ni pilas parcialmente llenas. Los niveles ocultos no se infieren, no se presenta total definitivo mientras haya zonas pendientes y ningún escaneo produce movimientos de stock. El piloto asistido de Coca-Cola presenta sus 48 posiciones fijas en una rejilla, conserva los recuentos confirmados al mover la cámara y permite confirmar cada pila con opciones 0, 1, 2, 3 y 4 o más; las pistas visuales de 2 a 4 bases alineadas requieren confirmación. La cámara permite calibrar cuatro esquinas sobre el mapa de Coca-Cola, proyectar sus posiciones en la imagen, marcar las observadas y tocar una pila en el visor para seleccionarla. Solo sigue traslaciones visuales pequeñas y coherentes; ante pérdida de referencias, deja de atribuir posiciones y exige recalibración. Observar una posición no determina cuántas latas ocultas contiene ni confirma automáticamente su cantidad. Una quinta lata ocasional se considera excedente irrelevante: cuatro es el máximo computable por pila, faltante mínimo cero, sin trasvases entre posiciones ni resta negativa.
- **Estado**: frágil.
- **Especificación**: pendiente.

### Recetas y escandallos

Saber lo que cuesta lo que se sirve.

- **Actores**: responsable de operación, responsable del negocio, supervisor.
- **Superficies**: recetas, detalle de receta, ingredientes, importación de recetas, mapeo con el terminal de venta.
- **Reglas propias**: el coste sale del precio actual del ingrediente; precio de venta y coste nunca se confunden; la ración es la unidad de comparación; un ingrediente obsoleto se archiva, no se borra ([ADR-0017](../4-decisiones/ADR-0017-archivado-de-ingredientes.md)). Una elaboración puede contener otras elaboraciones; el contrato de rendimiento, vendibilidad, coste y stock está en [ADR-0018](../4-decisiones/ADR-0018-elaboraciones-intermedias.md) y todavía no está implementado ([D32](../5-estado/DEUDA.md)). Quién ve precios está en [ACTORES-Y-ROLES](./ACTORES-Y-ROLES.md).
- **Estado**: consolidada.
- **Especificación**: pendiente.

---

## Cliente y eventos

### Carta

Publicar la oferta al cliente y consultarla en sala.

- **Actores**: cliente, persona en turno, responsable de operación.
- **Superficies**: carta pública sin sesión, carta interna, editor de carta, carta física en `/master/carta` (acceso Vitrina, en Otros del dashboard master).
- **Reglas propias**: es superficie pública y no expone dato interno alguno; la ficha de plato tiene presentación propia; las fotografías se normalizan al subirse. Quién edita la carta está en [ACTORES-Y-ROLES](./ACTORES-Y-ROLES.md).
- **Estado**: consolidada.
- **Especificación**: pendiente.

### Eventos, reservas y encargos

Concertar servicios con fecha y recoger lo que el cliente quiere.

- **Actores**: cliente, persona en turno, responsable de operación.
- **Superficies**: calendario de reservas del equipo, alta interna de reserva, eventos, encargos, formulario público por evento, encargo por enlace con token, documento de encargo impreso.
- **Reglas propias**: «+ Reserva» registra una reserva desde la sesión del equipo con cualquier fecha válida y cualquier hora del día, en punto o y media. Las restricciones de disponibilidad del formulario público no se aplican a esta alta interna. El pedido interno desde reservas muestra los nombres de producto sin negrita ni mayúsculas completas y permite leer hasta tres cifras en el campo de cantidad. En `/pedido`, «Ver pedido» permite añadir una nota a cada producto e indicaciones generales, pide confirmación al quitar la última unidad con «−» y conserva las notas al reabrir un encargo. El cliente completa su encargo sin sesión; el enlace con token es la credencial; el encargo se imprime como documento formal y como comanda de cocina, esta última sin precios ni datos fiscales.
- **Estado**: consolidada.
- **Especificación**: pendiente.

### Pabellón y actividades

Conocer y revisar la programación de la instalación deportiva.

- **Actores**: persona en turno, responsable de operación.
- **Superficies**: actividades, gestión, revisión de lo importado, formulario público de reporte, calendario mensual.
- **Reglas propias**: la programación llega como documento externo y se interpreta automáticamente; toda interpretación automática pasa por revisión humana antes de ser operativa. El detalle de actividad abierto desde el widget de horarios consulta la programación del día seleccionado; una actividad copiada en un turno no sustituye esa fuente, y una consulta fallida se avisa.
- **Estado**: en movimiento.
- **Especificación**: pendiente.

---

## Personas

### Propinas

Repartir lo que se ha ganado en común.

- **Actores**: persona en turno, responsable de operación.
- **Superficies**: propinas del equipo (`/dashboard/propinas`), propinas propias (`/staff/propinas`).
- **Reglas propias**: el reparto se agrupa por periodo; las deducciones son visibles y justificadas; la plantilla operativa determina quién participa. Quien puede abrir `/staff/propinas` puede capturar y guardar los botes lun–vie y sáb–dom (mismos datos que en gestión). Overrides por persona y confirmación del reparto siguen reservados a `manager`/`admin`.
- **Estado**: consolidada.
- **Especificación**: pendiente.

### Consumo personal

Imputar a cada persona lo que consume.

- **Actores**: persona en turno, responsable de operación.
- **Superficies**: consumo personal.
- **Reglas propias**: la cantidad consumida se convierte a unidad de compra para valorarla.
- **Estado**: frágil.
- **Especificación**: pendiente.

### Perfil y documentos

Dar a cada persona acceso a lo suyo.

- **Actores**: persona en turno, responsable de operación, master, candidato de alta (sin sesión).
- **Superficies**: perfil, documentos (nóminas, contratos, comunicados, sanciones), condiciones de contrato, alta laboral (`/dashboard/altas` y formulario público `/alta/[token]`).
- **Reglas propias**: cada persona ve solo sus documentos; las condiciones de contrato se versionan por tramos de vigencia y solo las edita el maestro; el maestro edita los datos personales de cualquier trabajador. El aviso del campo de visión de la cámara se abre en un Modal de sistema sobre Comunicados, no como imagen en una pestaña. El alta de quien aún no tiene cuenta es un expediente con token de un solo uso: [ADR-0015](../4-decisiones/ADR-0015-alta-laboral-por-token.md).
- **Estado**: consolidada.
- **Especificación**: pendiente.

---

## Conocimiento y gobierno

### Análisis de negocio

Convertir la operación en decisiones.

- **Actores**: responsable del negocio.
- **Superficies**: análisis e indicadores.
- **Reglas propias**: acceso restringido a los roles de gestión; ningún indicador se calcula en la pantalla.
- **Estado**: en movimiento.
- **Especificación**: pendiente.

### Analítica de uso

Saber cómo se usa el producto de verdad.

- **Actores**: master.
- **Superficies**: uso de la aplicación, analítica web, instalación de la aplicación.
- **Reglas propias**: acceso exclusivo del maestro; las vistas históricas incluyen personas inactivas porque excluirlas falsearía el pasado.
- **Estado**: consolidada.
- **Especificación**: pendiente.

### Copiloto

Responder preguntas del negocio en lenguaje natural, por texto o por voz.

- **Actores**: todos, con alcance limitado por rol.
- **Superficies**: chat y llamada de voz.
- **Reglas propias**: el copiloto respeta exactamente los permisos de quien pregunta; no inventa cuando no tiene el dato.
- **Estado**: frágil.
- **Especificación**: pendiente.

### Administración e importaciones

Traer al sistema lo que vive fuera.

- **Actores**: master, responsable de operación.
- **Superficies**: importaciones, mapeo de artículos del terminal, importación de recetas, importación de datos históricos.
- **Reglas propias**: una importación nunca sobrescribe en silencio; toda importación deja rastro de lo que hizo.
- **Estado**: tolerada.
- **Especificación**: pendiente.

---

## Cómo cambia este mapa

- Aparece una capacidad nueva → se añade aquí **antes** de construirla.
- Se retira una capacidad → se retira aquí y se anota en [CHANGELOG](../5-estado/CHANGELOG.md) por qué.
- Cambia el estado de una capacidad → se actualiza aquí, y si el motivo es un compromiso asumido, se registra en [DEUDA](../5-estado/DEUDA.md).

Una capacidad que no está en este mapa no existe como producto, aunque exista como código.
