---
documento: CHANGELOG
clase: inmutable
estado: vigente
capa: estado
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-09-27
caducidad: no aplica
supersede: PROJECT_STATUS.md (función de historial)
---

# CHANGELOG

## 2026-12-14

- **Sincronización de productos.** Una pantalla administra el vínculo del PLU con Recetas y la presencia independiente en Carta pública y comandero. Un primer vínculo no publica el artículo ni cambia su posición en el comandero.

- **Comandero BDP.** La cabecera distingue conexión y desconexión sin invadir el buscador. Bocadillos especiales se agrupan con los calientes; cervezas y vinos comparten sección. Se conserva la publicación del catálogo y los PLU de BDP. Ventas → Tickets carga por páginas, con los artículos, también al filtrar por hora. El resumen inferior coloca Total, importe y Enviar a la derecha y omite las unidades, con la misma altura aunque no haya productos. Enviar toma el ancho de 000,00 y todas las secciones del comandero mantienen sus tarjetas cuadradas, también en las cuadrículas 4×4. Los nombres quedan debajo del cuadrado, con al menos tres columnas y el mayor tamaño que permite ver la sección completa; el menos tiene una zona táctil propia, separada del toque de añadir.

## 2026-12-08

- **Edición de salidas de horas extra ya guardadas.** Desde el detalle de la semana o de Movements se puede cambiar el concepto sin rehacer el pago.

## 2026-12-02

- **Aviso de uso de notas de Horario.** Cualquier usuario lo ve mientras tiene abierto el editor de notas del día.

- **Pago de horas extra desde Horario.** Dashboard y Master comparten el detalle semanal azul y registran una salida de caja por confirmación, con pagos completos o parciales y desglose por trabajador en Movements.

- **Revisión plegada por albarán.** Control compras abre un único documento cada vez. Su editor de línea se monta como modal principal cuando se abre directamente desde la cola. Las facturas económicas se pueden consultar en una vista propia y no cuentan como albaranes pendientes de recepción.

- **Cola de atención en Control compras.** Los documentos pendientes se muestran arriba agrupados por albarán. Se distinguen los fallos de lectura, la confirmación pendiente y los documentos que siguen en proceso. Cada documento enlaza con su ficha y la corrección por línea mantiene la validación de recepción existente. Precios, gasto y avisos se consultan en un bloque desplegable. La lectura fallida se puede reintentar desde la cola. Si un reintento automático encuentra el stock ya registrado y verificado, termina de actualizar el estado del documento.

## 2026-11-30

- **Compras de caja con importe neto.** Staff, Master y Admin registran el mismo desglose neto que Movements (efectivo entregado menos vuelto), sin asiento independiente de cambio. Se conserva un apunte por caja afectada y la conciliación diferida de TPV2. El inventario incorpora también las denominaciones recibidas que no existían previamente. El histórico no se reescribe.

## 2026-11-26

- **Calculadora lateral completa sin scroll.** El panel de escritorio ajusta su altura al visor y a las cuatro filas de teclas; en ventanas de altura reducida, las teclas se ajustan al espacio disponible. Se conserva el desplazamiento únicamente dentro de la lista de historial y no cambia el diseño móvil ni Desglose.

## 2026-11-24

- **Calculadora rápida lateral en escritorio.** Desde 1024 px, se abre a la derecha en un panel compacto de 22 rem, reserva espacio horizontal y deja intacto el alto del modal o la página de trabajo. En móvil y en Desglose se conserva el panel inferior. No cambian teclado, operaciones, historial, copia ni cierre.

- **Cambio recupera el plano de cajas y el resumen superior.** El plano usa su proporción original y una anchura acotada por el alto visible, sin depender de un contenedor con tamaño intrínseco nulo. El cuerpo conserva el resumen de las dos direcciones y permite desplazamiento vertical si la pantalla es excepcionalmente baja; cabecera y acciones permanecen fijas. No cambia el flujo contable ni el selector de Compra.

## 2026-11-18

- **Control compras con datos reales y revisión de albaranes.** Nuevo acceso «Control compras» en «Otros» de Admin y Master, con icono realista. Analiza las recepciones confirmadas, el histórico canónico de precios y las cantidades inusuales en una pantalla compacta de fondo azul Marbella; muestra líneas pendientes y abre la revisión existente que valida K4 antes de escribir precio o stock. Las señales no ejecutan cambios contables y se actualizan al volver a la página, manualmente o mientras permanece abierta.

## 2026-11-02

- **Calibración de posiciones en cámara para Coca-Cola.** El piloto proyecta el mapa fijo de 48 pilas tras marcar cuatro esquinas, permite seleccionar una pila tocando su punto en el visor y seguir desplazamientos pequeños mediante textura local entre fotogramas. Si pierde la referencia visual, detiene la atribución de posiciones hasta recalibrar. Las marcas «observadas» no equivalen a cantidades confirmadas ni generan faltantes automáticamente; se mantiene la revisión por pila, el máximo de cuatro unidades y la ausencia de movimientos contables. Requiere pruebas con vídeos reales para verificar comportamiento con giros, perspectiva, reflejos y huecos.

## 2026-11-01

- **Piloto guiado de Coca-Cola con cámara dinámica y preguntas cerradas.** Presenta 48 pilas por ubicación fija, conserva las confirmaciones mientras se mueve el móvil, aporta pistas visuales de bases alineadas sin dar por ciertas las latas ocultas y permite responder 0, 1, 2, 3 o 4+. Calcula faltantes por producto solo al completar las posiciones pertinentes. Nunca descuenta de otras pilas ni genera cantidades negativas: la quinta lata ocasional se ignora a efectos de reposición. La cámara no reconoce todavía una posición automáticamente al cambiar de perspectiva; la selección de pila permanece manual y el piloto requiere prueba presencial.


- **Reposición por posición cenital y pilas de cuatro.** Las cuatro neveras quedan configuradas con las posiciones observadas: Coca-cola 48×4=192; Cerveza 41×4=164; Refrescos 27×4=108; Botellas 32×1=32. `replenishment_slots.units_per_position` permite convertir el recuento de círculos en una estimación de unidades, sin deducir la cantidad real en pilas parcialmente vacías. Se mantienen confirmación humana, ausencia de movimientos contables y acceso privado a la cuenta propietaria.


- **Primera versión de reposición visual de neveras, piloto privado.** Solo `hhector7722@gmail.com` ve «Reponer», lo encuentra en la búsqueda y puede acceder a la ruta y sus datos (RLS). Esa cuenta configura neveras, productos, niveles y capacidades, abre la cámara, obtiene candidatos de latas mediante detección circular local, revisa o corrige el número y confirma zonas. Los faltantes solo se presentan completos tras revisar todas las zonas. El escaneo no modifica stock, no envía vídeo al servidor y requiere validación presencial antes de considerarse recuento automático fiable.

## 2026-10-31

- **El asistente admite fotografías y PDF grandes dentro del límite de Vercel.** El navegador comprime imágenes antes de enviar archivos demasiado grandes y extrae localmente el texto de PDF voluminosos, conservando los límites de tamaño y páginas. Las herramientas de IA devuelven error explícito si la operación de base de datos falla o no está implementada, sin anunciar un éxito inexistente.

## 2026-10-28

- **El mosaico recupera el color original de Ventas y de sus indicadores.** Las cards interiores de Ventas, Último cierre y Mensual vuelven a sus tonos anteriores. En escritorio, los dos importes de Ventas quedan en tarjetas altas ajustadas al contenido y centradas en cada mitad; Último cierre y Mensual comparten medidas y posiciones en su retícula 3×2. Se elimina la sombra exterior del par y Horarios muestra sus semanas sin scroll dentro del widget.

- **La venta neta del día abierto coincide en widget, página y detalle.** Las tres vistas consultan la misma venta en directo y aplican el mismo cálculo provisional; los días cerrados mantienen la cifra registrada en el cierre. El modal de detalle presenta Productos sobre una sola superficie azul compartida con el resumen. En smartphone, las unidades del widget pierden peso visual para destacar los importes.

- **Ventas unifica su acabado azul premium en inicio, página y detalles.** El widget Ventas conserva el protagonismo; Último cierre, Ventas mensuales y Horarios usan un azul secundario sin matiz petróleo. En escritorio, Último cierre y Ventas mensuales recuperan seis métricas en dos filas de tres columnas, mientras que las tarjetas Ventas y Venta neta muestran el concepto encima del importe, con más altura y texto íntegro. Se conservan los datos, las acciones y la distribución móvil.

- **El azul de Ventas gana contraste visible en el mosaico.** El brillo y el canto del widget principal se diferencian claramente de Cierre, Mensual y Horarios; las tarjetas de importes dejan los tonos verde turquesa y los eventos de Horarios reciben el mismo tratamiento azul secundario, también en móvil.

## 2026-10-17

- **Se concilian cuatro errores de lectura heredados con la evidencia Mistral ya completada.** Ametller 15/09, Sant Aniol 10/09, Sanilec 10/09 y Santa Teresa 09/09 conservaban el fallo anterior de Gemini pese a tener todas sus hojas extraídas correctamente y líneas activas vinculadas. Una reparación de datos verificada retira solo la marca de error y devuelve las fichas a revisión; no confirma líneas ni crea movimientos de stock.

## 2026-10-13

- **La revisión de Ametller distingue un importe copiado como precio neto.** Cuando el OCR duplica el importe en esa columna y la cantidad por el precio impreso concilia sin descuentos ni cargos, la revisión humana puede resolver el aviso. K4 conserva el bloqueo ante cualquier diferencia real y sigue validando antes de recibir.

- **Albaranes incorpora la confirmación explícita de recepciones verificadas.** Gerencia y administración ven el botón en el detalle, también cuando no hay líneas verificadas pendientes, y pueden confirmar en lote cuando las haya. Cada línea pasa de nuevo por K4; el resultado distingue confirmadas, omitidas y bloqueadas, y los reintentos no duplican movimientos de stock.

## 2026-10-12

- **Albaranes permite corregir la unidad facturada y explica los rechazos de una revisión desactualizada.** La unidad elegida se conserva en la línea y en su propuesta; si otro dato cambia antes de confirmar, el mensaje indica qué revisar. K4 mantiene la validación económica y las recepciones pendientes no se aplican por esta corrección.

- **Los modales recuperan la navegación por niveles.** La flecha atrás vuelve a mostrar el modal inmediatamente anterior y queda visible dentro de la cabecera. Pulsar fuera, la X o Escape cierra toda la cadena desde cualquier nivel. Información y Manuales conservan el origen de sus visores al retroceder.

- **Master afina los accesos de «Otros» y su retorno.** Stock usa la imagen de Proveedores; Info y Altas llenan el contorno de sus iconos. Los modales abiertos desde «Otros» muestran una flecha que vuelve a ese menú, y cada nivel de Info, Manuales y sus visores vuelve al nivel inmediatamente anterior.

- **Master reordena «Otros».** Stock ocupa el lugar de Proveedores y abre Inventario, Mermas, Stock y Proveedores como en Admin. M obra, Compra e Info entran en ese menú. Se retiran de «Otros» los accesos directos a Proveedores, Albaranes, Horarios, Asistencia, Inventario y al listado de Stock; Albaranes conserva su acceso en el mosaico móvil.

- **Panabad muestra y aplica el descuento por caja en la revisión.** La pantalla separa precio impreso, porcentaje e importe neto, permite corregir una lectura errónea y calcula el precio efectivo desde el importe conciliado. La revisión queda versionada junto a la evidencia original; una línea cuyos importes no cuadran no se confirma.

## 2026-10-11

- **Stock 2.0 incorpora los ajustes de gerencia posteriores al recuento.** La cantidad firmada del ajuste se suma al saldo de unidades y el movimiento aparece en el historial del producto. El recuento certificado y los consumos ya registrados permanecen intactos.

## 2026-10-08

- **Albaranes permite resolver y recibir en una acción.** Un mapeo revisado y las líneas preparadas pasan por la vista previa técnica y la confirmación K4 sin exigir una segunda pantalla. La memoria automática solo aprende códigos y presentaciones de recepciones confirmadas, deja las similitudes dudosas en revisión y admite reintentos seguros de documentos parcialmente recibidos. Los rechazos quedan visibles para continuar la corrección. El listado distingue procesamiento, recepción completa, necesidad de atención y error técnico usando la comprobación de movimientos; `mapped` ya no equivale a recibido.

- **El modal de horarios deja de mostrar la actividad de otro día.** Al abrir un día desde el widget, consulta de nuevo las actividades del pabellón para esa fecha y usa la copia del widget solo mientras llegan. Los campos de actividad guardados en turnos no se emplean como respaldo; si la consulta falla, se avisa. Las lecturas antiguas ya no pueden sobrescribir un día al navegar deprisa. El editor reinicia el nombre de la actividad al cambiar de fecha. Se retiraron los datos de VOLEY del sábado copiados en seis turnos publicados del domingo 11 de octubre, sin modificar sus horas ni el personal asignado.

- **El pedido interno de reservas facilita la lectura de productos y cantidades.** El selector, el carrito y el detalle muestran los nombres sin negrita y convierten a caja oración los nombres que llegan íntegramente en mayúsculas. La rejilla y el carrito reservan espacio para cantidades de hasta tres cifras sin recortarlas.

- **Reservas permite al equipo registrar cualquier fecha y media hora.** «+ Reserva» abre un formulario dentro de Marbella App y admite cualquier día válido a las horas en punto o y media; la web pública conserva sus restricciones.

- **El cliente puede indicar detalles en «Ver pedido».** El resumen de `/pedido` muestra nombre, nota, cantidad y precio en una fila compacta, con nombres en caja oración y cantidades de hasta tres cifras legibles. Permite una nota por producto e indicaciones generales, las recupera al reabrir el pedido y confirma antes de quitar con «−» la última unidad.

- **Compra muestra el desglose del cambio como el de una caja.** «Añadir cambio» abre la superficie derivada blanca de recuento, con destino cuando corresponde y con Guardar/Cancelar; el formulario principal permanece detrás. El icono de Inicial se reduce ligeramente sin reducir su zona pulsable.

- **Albaranes reconcilia varias bases de IVA y separa los bloqueos reales.** Si todas las líneas más el IVA cuadran con el total, una base parcial leída como subtotal deja de generar un aviso falso. Los avisos del documento no bloquean líneas correctas; las propuestas históricas afectadas se versionan sin efecto económico. El alta de ingredientes fija la unidad base de stock coherente con la compra y se reparan los ingredientes sin movimientos que la tenían incorrecta. La revisión de una presentación incompatible muestra un único motivo claro.

- **Compra limpia los iconos y fija la fila Cambio.** Inicial y Cambio 1 usan imágenes sin marco; el importe sustituye al anillo de selección en la fila Caja. Las cajas empiezan más cerca del concepto y sus nombres se muestran en una sola línea con letra menor. La fila Cambio y su botón naranja permanecen visibles, atenuados mientras no haya vuelto; Escanear albarán queda centrado en el mismo eje.

- **Cambios por lluvia muestra el manual completo en una imagen.** El contenido reconstruido con tarjetas y textos se sustituye por la lámina proporcionada, con las cuatro esquinas redondeadas y desplazamiento vertical en móvil.

- **Cambio precisa la indicación del plano y acerca sus rótulos.** La frase bajo la imagen pasa a «Selecciona las dos cajas que intervienen en el cambio.» con letra ligeramente menor. Inicial y Cambio 2 suben un poco; el nombre de Inicial se mueve a la derecha y el de Cambio 2 a la izquierda, conservando un límite de ancho para evitar solapes.

- **Compra simplifica la selección de cajas y del vuelto.** Los iconos de caja comparten línea con «Caja», flotan sin tarjeta y muestran el nombre con peso normal. «Escanear albarán» se ajusta al texto y adopta el volumen de «Calculadora». El vuelto se añade desde un botón naranja que abre un desglose con Guardar/Cancelar; solo puede volver a una caja real que aportó dinero, y el destino se fija automáticamente cuando solo hay una.

- **Cambio aclara cómo usar el plano.** Una descripción pequeña en gris bajo la imagen indica «Selecciona en que cajas se hace el cambio.» y convive con el aviso de diferencia de importes.

- **Cambio ajusta la posición de dos rótulos del plano.** Los nombres de Inicial y Cambio 2 suben ligeramente; Inicial se mueve un poco a la derecha sin invadir el espacio del otro rótulo.

- **Cambio alinea los rótulos y el contorno del plano.** Inicial y Cambio 2 se separan ligeramente hacia los lados, mientras sus nombres vuelven a la misma altura con ancho limitado para que no se pisen. La imagen y su contorno comparten el mismo redondeo del modal.

- **Cambio separa visualmente las etiquetas y destaca las cajas.** Inicial y Cambio 2 dejan de compartir la misma línea de rótulos en el plano. Las cajas seleccionadas muestran su nombre blanco bajo la imagen redondeada del resumen. El fondo del plano queda ligeramente atenuado al abrirse y se atenúa más desde la primera selección; los iconos conservan su opacidad hasta elegir la segunda caja y entonces solo se atenúan los no seleccionados.

## 2026-10-07

- **Compra pasa a una sola pantalla sobre el modal azul.** Concepto y Precio en dos filas de dos columnas —etiqueta blanca a la izquierda, campo de texto blanco a la derecha—, una fila «Caja» con los iconos de Caja inicial, Cambio 1, Cambio 2, TPV 1 y TPV 2 y su nombre debajo, y un botón verde «Escanear albarán» que muestra la miniatura del documento con su cruz roja para quitarlo. Pulsar una caja abre su desglose derivado con Guardar/Cancelar; al guardar se añade el valor de esa caja. El cambio (vuelto) y su caja destino viven en la misma pantalla, y el pie mantiene Cancelar/Guardar.

- **El efectivo de Tpv 2 gastado en compras de urgencia se suma al Efectivo del cierre.** Si ese día aún no hay cierre, el importe —con el mismo tipo y cantidad de billetes y monedas— entra automáticamente en la línea Efectivo del cierre. El movimiento que retira ese dinero de la caja Tpv 2 es un `OUT` de esa caja; no es tarjeta ni pendiente.

- **Cambio muestra el nuevo plano de alta resolución.** La imagen facilitada incorpora las cajas, los TPV y sus rótulos con mayor nitidez. Las zonas de selección se recalibran sobre esos elementos y dejan de pintar copias encima; el zoom muestra el archivo original y el plano permanece legible aunque ambas cajas estén seleccionadas.

- **Cambio separa el resumen y el plano.** El plano deja un margen discreto en los laterales y abajo y redondea las cuatro esquinas. Las flechas y los signos «+» aparecen solo en el resumen superior. Las cajas seleccionadas crecen ligeramente, pierden el contorno blanco y cada una muestra debajo un botón verde «Añadir cantidad» que abre el desglose de su dirección.

- **Excepciones visuales locales.** Las reglas de espaciado, tamaño y composición siguen siendo el valor por defecto; un elemento con diseño concreto puede declarar su excepción y motivo sin alterar el resto. Las comprobaciones aceptan estilos compartidos y excepciones expresas. La primera columna de la tabla de receta vuelve a llamarse «Ingredientes».

- **La ficha de ingrediente cambia el HISTÓRICO por ACTIVIDAD.** Muestra el resumen de los últimos 30 días (número de compras, cantidad, precio medio ponderado, variación y última compra) con una micrográfica de precio y un aviso cuando la variación supera el 5 %. El histórico detallado ya no se carga al abrir la ficha: se consulta al pulsar «Ver historial». El resumen lo produce una única lectura agregada en base de datos.

- **Cambio: flechas del plano más legibles y zoom del plano.** Las dos curvas de intercambio aumentan grosor y separación, las puntas crecen y terminan antes de la caja destino para no solaparse con el icono. El plano permite zoom de 100% a 240% mediante controles − / porcentaje / + y rueda del ratón.

- **Cambio: iconos del plano recalibrados y etiquetados según la referencia visual.** Cambio 1, Inicial, Cambio 2, TPV 2 y TPV 1 se recolocan sobre los elementos físicos indicados del plano, cada uno incorpora una etiqueta roja compacta y las flechas de la cabecera pasan a una composición curva roja con contorno blanco.

- **El modal de Cambio pasa a una sola superficie visual y reduce el peso de sus iconos.** El contorno blanco se aplica al shell real del modal con grosor fino de sistema, desaparece el efecto de «imagen dentro de otro modal», la cabecera se compacta y se reducen tanto las cajas superiores como los iconos flotantes del plano.

- **Cambio entre cajas integra cabecera y plano real en una sola superficie.** El modal usa el nuevo plano realista de sala con contorno blanco y una cabecera oscura integrada en el mismo bloque. Las dos cajas seleccionadas ocupan los dos huecos blancos centrales de la cabecera, con las flechas entre ambas, y los iconos del plano se sitúan exactamente como en la maqueta aprobada, sin etiquetas superpuestas.

## 2026-10-04

- **La cabecera incorpora búsqueda global.** Permite abrir funciones autorizadas y encontrar ingredientes, recetas, proveedores y plantilla con acceso directo a la entidad; los albaranes se consultan al pedirlo. El recorte sigue al usuario efectivo de «Ver como». LIVE conserva su acción y visibilidad, con el PNG facilitado como icono compacto.

- **La revisión separa el aviso del documento de las líneas que requieren una
  acción.** Un total o subtotal pendiente se muestra una vez para el albarán;
  los productos sin otra incidencia no piden una edición individual. La misma
  comprobación sigue bloqueando una recepción automática.

- **La revisión reconoce descuentos demostrados por el propio albarán.** Si
  una cabecera de porcentaje se pierde pero la ecuación coincide, se conserva
  como porcentaje; un descuento en euros requiere precio neto unitario
  explícito y las dos igualdades verificadas. Los importes ambiguos continúan
  en revisión y esta corrección no invoca K4.

- **La revisión de albaranes reconoce dos lecturas verificadas.** Un bulto
  único con 10 kg impresos se valida por el peso facturado, y la columna
  «Importe» de Santa Teresa se distingue del precio unitario «Pre+Iva» solo
  cuando cantidad, precio e IVA concilian. La propuesta conserva la evidencia
  original y mantiene las demás dudas económicas para revisión.

- **Revisar/Mapear resuelve los avisos de identidad y presentación que el
  usuario acaba de corregir.** La propuesta sucesora K5 conserva los avisos
  de importes, descuentos y totales que siguen sin cuadrar; un mapeo por sí
  solo no habilita una recepción insegura.

- **La relectura histórica termina sin duplicar efectos económicos.** Las 53
  hojas del periodo tienen extracción Mistral correcta; las 25 recepciones,
  25 movimientos y 8 registros de precio conservan sus huellas. Se retiran
  las RPC, función Edge y secreto exclusivos de Docling. La retirada del
  servicio del mini-PC espera a que el dispositivo vuelva a estar conectado.
  El versionado K5 de una revisión humana deja de chocar con la unicidad de
  la fila extraída, desbloqueando el mapeo de SHERS.

- **Mistral pasa a ser el único extractor de albaranes.** El escáner ya no
  selecciona Docling, «Reprocesar con Mistral» vuelve al original, y la
  relectura histórica recorre las hojas desde el primer albarán de la etapa
  Docling sin una extracción Gemini correcta. Los trabajos históricos
  reutilizan OCR por hash y versión y no ejecutan K4. Las líneas y evidencias
  antiguas se conservan para auditoría. [ADR-0023](../4-decisiones/ADR-0023-mistral-unico-y-relectura-historica.md).

## 2026-10-03

- **La recepción automática admite albaranes capturados por supervisores.** Un
  actor técnico `manager` exclusivo ejecuta K4 después de todas las barreras
  de seguridad; la propuesta conserva al capturador y cada confirmación nueva
  registra en privado quién capturó y qué identidad económica actuó. El
  supervisor no puede confirmar manualmente. [ADR-0022](../4-decisiones/ADR-0022-actor-tecnico-recepcion-automatica.md).

- **Mistral OCR entra en el circuito de albaranes por fases.** La evidencia en sombra conserva respuesta y JSON canónico sin efectos económicos. El procesador duradero de Supabase y Vercel verifica el archivo, reutiliza OCR por hash y versión, genera propuestas K5 y conserva métricas y errores. La recepción automática pasa exclusivamente por vista previa y K4 cuando la configuración de servidor la habilita; Docling sigue disponible como contingencia. La revisión muestra primero las incidencias y sus motivos concretos. [ADR-0021](../4-decisiones/ADR-0021-extraccion-canonica-y-recepcion-automatica-albaranes.md).

- **Las hojas de un albarán se validan juntas.** El escáner declara el número esperado; la recepción automática espera las evidencias de todas las hojas y bloquea una hoja fallida. K4 reconoce el hash de un adjunto vinculado, manteniendo la comprobación de procedencia. [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md).

## 2026-10-02

- **El recuento pendiente muestra lo contado, no la comparación con el stock teórico.** Al abrir un recuento pendiente, gerencia ve la cantidad de barra, la de cámara y el total que introdujo quien contó. El total físico y la cantidad teórica siguen guardándose para que la certificación calcule la diferencia. [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md).

- **Master edita el contacto y los datos bancarios de la ficha.** En `/profile`, los modales de «Contacto» y «Datos bancarios» ganan el lápiz de edición para el usuario master: teléfono e IBAN se guardan desde la propia ficha del empleado, con validación de 9 dígitos y de formato IBAN. [ACTORES-Y-ROLES](../1-producto/ACTORES-Y-ROLES.md).

- **El encargo se imprime también como comanda de cocina.** El icono del gorro de cocina en el modal del pedido genera un PDF con el estilo del presupuesto pero sin precios ni datos fiscales: comensales, fecha, hora, productos con sus observaciones y cantidades. Admite los mismos idiomas (català, español, english) y un campo de observaciones que, si se rellena, aparece al final del documento; si se deja vacío, no se imprime. La comanda muestra el logo y el nombre alineados, sin el rótulo «Comanda»; la fila de datos es Fecha, Hora, Comensales y Cliente, con cada valor junto a su concepto; y solo lleva comida: las bebidas (categorías «Bebidas», «Cafetería») se excluyen. [DOCUMENTOS-IMPRESOS](../2-diseno/DOCUMENTOS-IMPRESOS.md).

## 2026-09-30

- **El recuento de inventario se captura y se certifica por separado.** Cualquier persona puede contar en `/dashboard/inventory` y guardar; el recuento queda pendiente de certificar. Solo `manager`/`admin` lo certifica (acceso «Pendientes» en el cromo de la pantalla) y entonces escribe movimientos `INVENTORY_COUNT` en el ledger. Rechazar no produce movimientos. El histórico (`/dashboard/inventory/ledger`) y la merma siguen restringidos a gerencia. [ADR-0019](../4-decisiones/ADR-0019-inventario-captura-y-certificacion.md).

- **Inventario: cromo en dos filas y tarjetas con contorno blanco.** La primera fila, de izquierda a derecha, es buscador, filtro, edición, pendientes, Nuevo y Guardar; el selector Barra/Cámara va en una segunda fila propia, centrado. «Pendientes» se pinta en naranja (nuevo token `color.naranja`) y solo aparece si hay recuentos pendientes; «Nuevo» se pinta en blanco. Los títulos de categoría van en blanco y las tarjetas llevan el mismo contorno blanco que la tarjeta de pedido. Desaparecen el subtítulo «Recuento de existencias por ubicación» y la etiqueta «Guardar recuento» (ahora «Guardar»). [TOKENS](../2-diseno/TOKENS.md), [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **El borrador del recuento de inventario es compartido y en tiempo real, como el de pedidos.** Lo que apunta una persona lo ven las demás al instante y persiste aunque se cierre la aplicación. Se vacía al guardar y con el nuevo botón «Nuevo» (primario) del cromo. Deja de vivir en el dispositivo. [ADR-0020](../4-decisiones/ADR-0020-borrador-compartido-de-inventario.md).

## 2026-09-29

- **Notificaciones de reserva y pedido cliente: sale Hernán y entra Willy.** Los avisos de nueva reserva y de pedido cliente (campana del calendario y push) dejan de avisar a Hernán y pasan a avisar a Willy. Destinatarios: Alba, Fernando, Willy y Héctor.

## 2026-09-28

- **El detalle semanal de horas extras incorpora Calculadora y Desglose.** En los modales de semana del dashboard master, del dashboard administrativo y de `/dashboard/overtime`, ambos accesos aparecen debajo del recuadro con la fila reutilizable `QuickCashTools`, sin modificar el ancho ni la lista de trabajadores. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **La distribución de semanas frontera de agosto admite totales diferentes de la jornada contractual.** En `/staff/history` el botón Guardar no exige igualdad: el total previsto fuera de agosto determina la deuda, mientras la jornada contractual mantiene el umbral de extras. Se siguen rechazando horas en días sin contrato staff activo y valores diarios fuera de 0–24. [HORAS](../3-ingenieria/dominio/HORAS.md).

## 2026-09-27

- **Las semanas frontera del cierre de agosto admiten una distribución prevista por trabajador.** En `/staff/history`, el resumen semanal permite al manager indicar las siete horas previstas cuando una semana cruza agosto. Ese hecho vive en `weekly_expected_hours`: las horas previstas que caen en agosto quedan exentas de deuda sin reducir el umbral de extras. No se deriva de fichajes ni de `shifts`; `weekly_snapshots` y `weekly_snapshot_days` siguen siendo resultado exclusivo del Writer. [HORAS](../3-ingenieria/dominio/HORAS.md), [DEUDA](DEUDA.md).

- **Tres extras gestionados reutilizables.** Extra 1–3 viven en `profiles` con `staffing_mode = managed_extra`, jornada 0 h y tarifa inicial 10 €/h. En el horario, una sola fila `Extra` asigna el slot libre de ese día. No fichan: manager escribe asistencia. Bootstrap idempotente: `npm run bootstrap:managed-extras`. [HORAS](../3-ingenieria/dominio/HORAS.md), [GLOSARIO](../GLOSARIO.md).

- **La vitrina ya no admite un producto escrito a mano.** Se elige uno de la carta virtual y el precio se copia de ahí. Al abrir la hoja vacía se colocan los productos que ya tienen categoría. Helados y extras no tienen hoja.

- **Al cerrar el desglose o la calculadora, la fila queda debajo del recuadro.** Vive en el marco, en el flujo, y no se coloca con una coordenada fija: no tapa el pie. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **En el desglose, Total y Nuevo se alinean con las cajas de cantidad.** «Nuevo» abraza la palabra y lleva el volumen del botón. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **La calculadora reordena las dos columnas de la derecha.** De arriba abajo: AC y borrar, % y ÷, × y −, + e =. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **La calculadora enseña la operación completa.** Mientras se escribe, el visor grande muestra la cuenta (`6×6`). Tras el igual, esa cuenta queda en gris y el resultado ocupa el visor grande. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Desglose y Calculadora se centran bajo el modal.** Van juntos, no pegados a los cantos. Sobre el fondo oscuro llevan el volumen del botón de sistema: hilo, brillo y sombra. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **El desglose de borrador recuerda el último recuento.** Se guarda en el dispositivo y vuelve al abrir el panel. El total deja el pie y ocupa la celda a la derecha de la moneda de 1 céntimo. «Nuevo», botón primario, pone las cantidades a cero. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Otros del dashboard master tiene una segunda página.** Se desliza en horizontal y los puntos indican la página. Vitrina abre `/master/carta`.

- **La matriz de elaboraciones intermedias cierra B0–B10.** El listado de Recetas usa `get_recipe_cost_v2` cuando hay elaboraciones: un coste inválido o sin materia prima no sale como óptimo. La vendible sin subrecetas sigue en `get_recipe_cost`. Pesto y Brava siguen pendientes de datos reales. [D32](DEUDA.md).

- **La importación legacy y el Copilot dejan de componer recetas por su cuenta.** Un overwrite no toca una receta que ya contiene elaboraciones y no borra `recipe_subrecipes`. Una receta nueva queda vendible. `gestionar_recetas` lee `recipe_stock_requirements_v2_rows` y `get_recipe_cost_v2`: si la expansión o el coste no son válidos, no enseña cantidades parciales ni un cero falso. La ficha directa sin subrecetas sigue en `get_recipe_cost`. [D32](DEUDA.md).

## 2026-09-26

- **Recetas TPV solo mapea recetas vendibles y muestra la materia prima expandida.** El selector filtra `is_sellable`. El servidor rechaza mapear una elaboración interna y no borra un mapping antiguo. El panel lee `recipe_stock_requirements_v2_rows` con multiplicador 1. La composición se sigue editando en Recetas. [D32](DEUDA.md).

- **El ranking de margen usa el coste recursivo.** `get_product_margin_ranking` llama a `get_recipe_cost_v2` una vez por receta. Si ese coste no es válido, el coste y el margen quedan en blanco: no se sustituyen por cero. Las subrecetas entran en ese coste. [D32](DEUDA.md).

- **El consumo personal de ración completa expande hasta materia prima.** `process_staff_consumption` usa `recipe_stock_requirements_v2_rows` y sigue escribiendo `WASTE` con referencia `STAFF-*`. La media ración directa conserva `quantity_half` y la convierte a la unidad base. La media ración con subrecetas no se escribe. Una elaboración interna no es un producto de consumo. [D32](DEUDA.md).

- **Desglose y Calculadora pasan a una fila bajo el modal.** «Desglose» queda a la izquierda, botón secundario, y «Calculadora» a la derecha, botón primario. No llevan icono y no cambian el ancho del modal. La calculadora ya no muestra el resultado al teclear: sigue la lógica de la calculadora básica de iOS y resuelve al pulsar `=` o el siguiente operador. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **La merma de receta expande hasta materia prima.** `processRecipeWaste` lee `recipe_stock_requirements_v2_rows` y escribe con `record_waste_movements`. Si la expansión no está bien, o la receta válida no tiene materias primas, no escribe. La merma manual de ingredientes no cambia. No hay stock de elaboraciones intermedias. [D32](DEUDA.md).

- **La venta TPV descuenta la expansión recursiva.** `process_ticket_stock_deduction` agrupa las líneas por receta, expande con `recipe_stock_requirements_v2_rows` y escribe un SALE por ingrediente físico. Si una receta con multiplicador neto positivo no está `ok`, no escribe nada del ticket. Una expansión válida y vacía no bloquea. Un ticket sin líneas persistidas no se cierra. Si hay líneas y el resultado es cero materias primas, la corrida queda en `private.ticket_stock_deduction_runs` con recuento cero; uno antiguo que ya tiene SALE y no está en esa tabla no se reprocesa ni se rellena. [D32](DEUDA.md).

- **La expansión de stock se puede leer en filas.** `recipe_stock_requirements_v2_rows` llama una vez a `get_recipe_stock_requirements_v2` y aplana el JSON. No recorre la receta. Si `ok` es false, las cantidades siguen sin ser seguras para escribir. [D32](DEUDA.md).

- **La carta solo proyecta recetas vendibles.** El selector y los editores usan `is_sellable`. Un mapeo TPV hacia una elaboración interna no se borra: la carta lo ignora, no usa su precio ni su foto, y el artículo vuelve a poder enlazarse a una vendible. Las fichas de cocina siguen listando ambas y marcan la interna. Recetas TPV, ventas, stock, merma e importaciones siguen pendientes. [D32](DEUDA.md).

- **La ficha puede componer elaboraciones.** Ingredientes y elaboraciones conviven como componentes. La relación se guarda en `recipe_subrecipes`; el ciclo lo rechaza la base. El coste de la receta completa usa `get_recipe_cost_v2` cuando hay subrecetas. La media ración con subrecetas no calcula coste ni margen. Ventas, TPV y stock siguen sin expandirlas. `recipe_combos` sigue siendo el menú. [D32](DEUDA.md).

## 2026-09-25

- **La ficha distingue receta vendible y elaboración interna.** El catálogo y la creación usan `is_sellable`, nunca el precio. Una elaboración interna exige rendimiento, no muestra precio ni food cost, y su ficha lee `get_recipe_cost_v2`. La ficha vendible sigue en `get_recipe_cost`. El panel de coste de elaboración sigue oculto en la vista restringida, con la misma puerta que el panel de precio: no se enseña información económica nueva al personal. «Sin categoría menú» lista solo recetas vendibles sin categoría. Todavía no se puede meter una receta dentro de otra, y las ventas no expanden elaboraciones. [D32](DEUDA.md).

- **Queda cerrado el modelo de elaboraciones intermedias.** Una receta puede contener ingredientes y otras recetas, declara vendibilidad y rendimiento, y su coste y su stock se expanden hasta la materia prima. No está implementado. [ADR-0018](../4-decisiones/ADR-0018-elaboraciones-intermedias.md), [D32](DEUDA.md).

- **La base ya puede guardar una subreceta.** `recipes` tiene `is_sellable` y rendimiento, y `recipe_subrecipes` une receta con receta. Las recetas actuales quedan vendibles y sin rendimiento. El coste, el stock y la pantalla no cambian. [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md).

- **Existe la expansión física de una receta.** `get_recipe_stock_requirements_v2` llega a las materias primas en su unidad de stock y suma el mismo ingrediente aunque venga por varias ramas. La venta sigue descontando solo los ingredientes directos. [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md), [D32](DEUDA.md).

- **Una subreceta no puede cerrar un ciclo.** `recipe_subrecipes` rechaza el enlace, directo o indirecto, también si dos escrituras concurrentes se cruzan. La ficha y el stock no cambian. [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md), [D32](DEUDA.md).

- **Existe el coste recursivo v2.** `get_recipe_cost_v2` reparte el lote según el rendimiento y deja el total en blanco si una rama falla. `components[].cost_eur` es la aportación ya escalada a la receta pedida. La ficha sigue llamando a `get_recipe_cost`. [PRECIOS-Y-COMPRAS](../3-ingenieria/dominio/PRECIOS-Y-COMPRAS.md), [D32](DEUDA.md).

## 2026-09-22

- **La calculadora rápida y el desglose pasan a un dock lateral arrastrable.** Los dos iconos viven en un dock vertical pegado al canto derecho, como el asa lateral de una web. Se arrastran por toda la altura y la posición se recuerda por dispositivo; por defecto se sientan sobre la pestaña inferior sin taparla, y la calculadora queda encima del desglose. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Asistencia de plantilla: cada fichaje es una fila plana, no una card gris.** El fondo `color.superficie.inactiva` desaparece; los registros de cada día se separan con un filete horizontal de 1 px en `color.borde` y ganan una respiración vertical mínima, sin cambiar la alineación de nombre y horas. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Inventario: las tarjetas de recuento se alinean con las de Pedidos.** Misma tarjeta de producto (imagen, nombre y unidad) y misma barra de sumar y restar cantidades, con papelera para quitar un artículo del recuento. El selector Barra/Cámara pasa a densidad compacta y se ajusta al contenido. [D27](DEUDA.md#d27--controles-interactivos-que-no-son-button).

- **Pedidos: elegir otro proveedor abre su pedido, no el anterior.** El proveedor del pedido vive en la URL, así que la selección desde la pestaña «Pedidos» cambia siempre al proveedor elegido aunque ya estuvieras dentro de otro.

- **Inventario: el recuento en curso no se pierde al salir de la pantalla ni cerrar la aplicación.** Las cantidades contadas se guardan como borrador en el dispositivo, por usuario, y se restablecen solo al certificar el recuento. [DEUDA D30](DEUDA.md#d30--el-borrador-del-recuento-de-inventario-vive-en-el-dispositivo).

- **Plato Marbella: los tramos se eligen en un modal, no en una lista bajo el plato.** El plato vacío ya no muestra opciones debajo. Se pulsa la zona del entrante, el principal o la guarnición —o la foto ya colocada— y se abre el selector de ese tramo; elegir cierra el modal y deja el producto en el plato. El orden es libre y se puede cambiar un tramo sin rehacer los demás. El aviso «Sin tramo asignado» desaparece del modo lectura y permanece en la edición de carta.

## 2026-09-21

- **Alta laboral pública: las fotos del documento se reducen antes de enviarse.** Una foto de móvil superaba el límite de envío y el alta fallaba al pulsar «Enviar». El formulario redimensiona y recomprime a JPEG las imágenes antes de mandarlas, conservando la legibilidad del documento.

- **Los vídeos operativos dejan de replicarse en cada despliegue.** Manuales y clips de fichaje sin datos personales se sirven desde el contenedor público `manuales` de Supabase Storage, limitado a MP4 y sin escritura desde el cliente. El manual de cobros, que muestra un nombre completo, vive en `manuales-privados` y se abre con una URL firmada tras autenticar.

- **La exención de deuda de agosto se prorratea por días reales.** En semanas que cruzan julio/agosto o agosto/septiembre, solo los días fuera de agosto pueden generar deuda contractual; ordinarias y extras siguen usando la jornada efectiva completa. [HORAS](../3-ingenieria/dominio/HORAS.md).

- **El catálogo de ingredientes puede retirar un duplicado sin borrarlo.** `ingredients.archived_at` marca un ingrediente como archivado: deja de ofrecerse en catálogos, recetas, pedidos, inventario, mermas y mapeos, y se puede reactivar. [ADR-0017](../4-decisiones/ADR-0017-archivado-de-ingredientes.md).

- **Se corrige el duplicado `AQUARIUS NARANJA LATA`.** Su mapeo de proveedor y su línea de albarán apuntan al ingrediente canónico `Aquarius naranja`; el duplicado queda archivado sin borrar la evidencia ni el histórico.

## 2026-09-20

- **Inventario: el recuento entra en la plantilla de gestión.** El cromo (título, selector Barra/Cámara, buscador y filtro) flota sobre el envolvente y deja de ser una tira blanca; los artículos pasan a fichas de catálogo con su barra de cantidad. [PATRONES P13](../2-diseno/PATRONES.md#p13--pantalla-de-gestión), [PATRONES P10](../2-diseno/PATRONES.md#p10--barra-de-cantidad).

- El precio de ingrediente queda definido como una única magnitud canónica en
  `current_price` por `purchase_unit`. La base de datos retira el writer de pack
  y limita los cambios a K4 o a la nueva operación manual auditada.

Historial cronológico de Marbella. **Append-only**: se añade arriba y nunca se edita ni se reordena lo anterior.

Este documento responde a «¿qué cambió y cuándo?». Para «¿cómo está el producto hoy?» está [ESTADO](ESTADO.md). Separar esas dos preguntas es la corrección estructural de mayor impacto de toda la arquitectura documental: antes compartían un fichero de 1.288 líneas donde la segunda era irrespondible.

## Qué se anota aquí

- Capacidades que nacen, cambian de comportamiento visible o se retiran.
- Reglas de negocio que cambian.
- Decisiones estructurales, con enlace a su ADR.
- Deuda pagada y deuda aceptada.
- Cambios de terminología de uso frecuente.
- Cambios en el propio corpus documental.

## Qué no se anota

- Correcciones de defectos sin consecuencia visible.
- Refactorizaciones internas sin cambio de comportamiento.
- Detalle de implementación. Eso está en git.

## Formato

Una entrada por cambio, agrupadas por fecha descendente. Cada entrada: qué cambió, para quién y con qué consecuencia. Una o dos frases. Si necesita más, necesita un ADR o una especificación, y aquí solo va el enlace.

## 2026-09-18

- **Alta laboral pública: hueco normal entre cajas de la misma fila y conceptos en blanco.** El espacio entre cajas emparejadas es `espacio.4`. Nombre, apellidos y el resto de conceptos se leen en blanco y negrita, con el mismo tipo que el valor.

- **Alta laboral pública: más aire entre cajas de la misma fila.** Nombre y apellidos, documento y afiliación, nacionalidad y nacimiento, teléfono y correo dejan `espacio.8` entre sí. Anverso y reverso quedan centrados en su columna.

- **Alta laboral pública: el valor se lee como la etiqueta, y el documento se ve.** El texto escrito en las cajas usa el mismo tamaño que el concepto, sin negrita. Anverso y reverso muestran miniatura y una cruz roja en la esquina para quitar el archivo.

- **Asistencia de plantilla: las cards de fila no llevan contorno.** El agrupado se lee solo con `color.superficie.inactiva`, sin filete. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Alta laboral pública: filas más aireadas, nacionalidad sin flecha y domicilio a la misma altura.** El formulario se reparte en el alto visible. Entre el concepto del documento y anverso/reverso hay más espacio. La nacionalidad ya no muestra la flecha nativa.

- **Asistencia de plantilla: la marca se lee a la derecha.** Horas, cruz y F/P quedan justificadas al canto de la columna, con `espacio.1` de margen. La card de cada fila usa `color.superficie.inactiva` y un filete `color.borde.marcado` para verse sobre el papel sin gritar. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Reporte: el logo sube y se agranda.** Sin el hueco de la barra de la app ni el título de PageScreen, el logo queda pegado al canto superior y se lee a 96 px, por encima de las cards del fin de semana.

- **Alta laboral pública: anverso y reverso como el resto de datos.** Sin card azul ni caja blanca. El concepto es «Imagen del documento de identidad (DNI/NIE/Pasaporte)»; cada lado se elige con un botón a la izquierda.

- **Alta laboral pública: cajas a la mitad, fecha y nacionalidad en blanco, correo con `@gmail.com`.** Las cajas miden la mitad del táctil. Nacionalidad y nacimiento salen vacías; al pulsar se abre el desplegable o el calendario. El correo trae `@gmail.com` escrito y se puede borrar.

- **Asistencia de plantilla: cada fichaje es una card hundida.** Nombre y marca (horas, F/P o cruz) van juntos, sin aire interior, sobre `color.superficie.hundida`. La cruz de no registrado mide lo mismo que la hora. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Reporte: participantes con teclado numérico y finalización en 15:30.** Al contar personas sale el teclado de dígitos. El desplegable de hora de fin se abre en 15:30; se puede subir o bajar por el mismo listado. La hora de inicio no cambia.

- **Asistencia de plantilla: F, P y la cruz alinean con las horas.** En `/staff/history`, la inicial de festivo/personal y la cruz de no registrado ocupan el mismo hueco derecho que la entrada y la salida. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Alta laboral pública: título centrado en EA Sports y logo a la derecha.** Se retira el subtítulo «Datos para tu contrato». El cromo ocupa el ancho visible; el formulario sigue a `max-w-lg`.

- **Reporte: la fecha se alinea con el resto del formulario.** La caja de fecha usa el mismo aspecto que Horari y Activitat, el envío queda centrado con contorno blanco y un 0 de participantes no se muestra.

- **Alta laboral: el formulario público cabe de un vistazo.** Nombre y apellidos, documento y afiliación, nacionalidad y nacimiento, teléfono y correo, anverso y reverso van en la misma fila. La nacionalidad se elige de lista (España primero), el teléfono son 9 dígitos y el correo puede añadir `@gmail.com`. [ADR-0015](../4-decisiones/ADR-0015-alta-laboral-por-token.md).

- **Plat Marbella: ración compacta, no miniaturas.** Bol, principal y guarnición se sirven más grandes y más juntos, con un solape ligero; la porcelana se ve alrededor del conjunto, no entre tres iconos.

- **Plat Marbella: ración sobre vajilla, no a rebosar.** Las tres elecciones caben enteras en el hueco del plato, con porcelana visible alrededor; el bol, los calamares y las verduras ya no se comen el borde.

- **Plat Marbella: un plato, no tres recortes.** Las raciones se colocan enteras sobre la vajilla según su tipo (bol, principal, guarnición), no según el orden de elección. El bol se ve completo.

- **Horario: el evento se lee en compacto.** En las cards de sáb/dom, el tramo del evento muestra minutos solo si son :30; si no, la hora lleva `h` (`8h - 21:30`). El turno no cambia. [CONTENIDO-Y-TONO](../2-diseno/CONTENIDO-Y-TONO.md).

- **Horario: sáb/dom reparte horario, pax y categoría en tres columnas iguales.** En las cards del widget, esa fila ocupa todo el ancho y cada valor queda centrado en su columna. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Supervisor ya no es staff con otro nombre.** Puede editar la carta y ver recetas con precio; no abre DNI ni nóminas ajenas, no guarda horarios ni avisos, no escribe la nota del día de otra persona y el copiloto no le deja gestionar carta ni consultar coste laboral. [ACTORES-Y-ROLES](../1-producto/ACTORES-Y-ROLES.md).

- **Plat Marbella: el emplatado llena la vajilla.** El plato deja los aros dibujados. Las tres raciones se sirven grandes, juntas y hasta el reborde, como un plato de restaurante.

- **Home: en escritorio se cambia de panel con el scroll horizontal.** Entre `/dashboard`, `/master/dashboard` y `/staff/dashboard`, el trackpad o la rueda desplazan la misma pista que el deslizamiento del teléfono. Los indicadores de abajo siguen siendo un camino visible. [PATRONES](../2-diseno/PATRONES.md), [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Alta laboral: un expediente, no tres documentos.** El maestro envía un enlace al candidato; él rellena ficha, IBAN y fotos; el maestro completa contrato y genera el PDF al gestor; al crear o vincular la cuenta, esos datos pasan al perfil. [ADR-0015](../4-decisiones/ADR-0015-alta-laboral-por-token.md).

- **Coste laboral: el mes en curso sin resumen no es un error.** Coste, Fijo y M.O./Vtas quedan en blanco, se ven las extras y un aviso dice que la nómina está pendiente. Un mes ya cerrado sin resumen sí grita. [COSTE-LABORAL](../3-ingenieria/dominio/COSTE-LABORAL.md).

- **Coste laboral: el resumen de agosto ya cuenta.** El PDF de gestoría que pdf2json no abría (cabecera XRef, página girada) se lee con pdfjs-dist y deja el coste oficial del mes. Agosto deja de aparecer como mes sin nómina.

- **Horario: una nota nueva avisa a Héctor.** Al guardar una nota por primera vez en el modal de un día, llega un push solo a él: quién la escribió, el día del horario (no cuándo la creó) y el texto. Editar una nota ya existente no vuelve a avisar.

- **Cámaras: Registros se ve como Actualizar.** El botón deja la píldora de cristal sobre el vídeo; es el Button `secondary` de sistema, en la misma fila. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Cámaras: registros usa el Modal de sistema.** El listado de conexiones deja el overlay verde ad hoc; abre el panel oscuro de la app y deja cabecera y TabBar en segundo plano. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Plat Marbella: emplatado, no collage.** El configurador deja los tres gajos. Cada elección se recorta y se sirve sobre un plato llano, solapando las demás como un plato de restaurante.

## 2026-09-17

- **Cobro de deuda: no hay plazo.** Da igual dos días o cuatro meses: el puente vigila toda cuenta abierta y el cierre del día en que se cobra. [TESORERIA](../3-ingenieria/dominio/TESORERIA.md).

- **Cierre de caja: un cobro con datáfono de otra fecha es tarjeta, no efectivo.** El esperado es ventas − pendiente + cobros − tarjeta y ya no se sustituye por el efectivo de los tickets del día cuando la resta queda negativa. [TESORERIA](../3-ingenieria/dominio/TESORERIA.md).

- **Pedido a proveedor: el aviso dice quién lo tramitó.** El mensaje pasa a «Hoy ya se ha tramitado un pedido para este proveedor (Nombre)», con el nombre operativo de quien pulsó Descargar, Enviar o Proveedor. [precios y compras](../3-ingenieria/dominio/PRECIOS-Y-COMPRAS.md).

- **Iconos de calculadora y desglose: no tapan la TabBar.** Si la cápsula está visible, suben y se sientan encima; si está oculta o no hay barra, bajan al canto. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Pedido a proveedor: aviso si ya se tramitó hoy.** Tras Descargar, Enviar o Proveedor, el pedido queda tramitado. Al volver a pedir a ese proveedor el mismo día (Europe/Madrid) aparece un aviso discreto: «Hoy ya se ha tramitado un pedido para este proveedor.» No bloquea. [precios y compras](../3-ingenieria/dominio/PRECIOS-Y-COMPRAS.md).

- **Plat Marbella: la comida llena la vajilla, sin recuadro blanco.** En el configurador, cada elección se recorta del fondo de estudio y ocupa su tramo del plato. No hace falta volver a subir las fotos. Las altas nuevas conservan transparencia.

- **Albaranes: Escanear arranca el proceso.** Desde el modal de opciones ya no hay un segundo botón: sale el selector de proveedor y la cámara. Albaranes y Escanear usan el tipo de 12 px del Button. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Desglose de borrador: misma altura que la calculadora.** La rejilla se compacta (cinco columnas, celdas más bajas) para igualar el panel; el recuento de caja no cambia. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Teclado de calculadora: pastillas, no círculos.** Las teclas son anchas y bajas (48 px) para que el panel ocupe menos alto. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Iconos de calculadora y desglose: canto inferior de la pantalla.** En recuentos y arqueos dejan de flotar dentro del modal; van en la última fila visible. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Calculadora y desglose abiertos: los iconos quedan detrás.** Con el panel abierto no se ven los flotantes. Un chevron sutil (V) arriba minimiza y los devuelve. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Iconos de calculadora y desglose: franja inferior, centrados, fuera del modal.** Van al canto visible de la pantalla, en una fila, el par centrado. No forman parte del modal; el panel cede hueco. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Albaranes: Albaranes y Escanear van centrados.** En el modal de opciones el par queda en el centro del ancho, como el fichaje staff; ya no se pegan a un lado.

- **Calculadora y desglose: mismos iconos, una fila, sin tapar botones.** Los dos flotantes miden igual, van juntos a la izquierda y no cubren el pie ni el teclado. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Calculadora y desglose conviven con el modal padre.** Dejan de ser un overlay a pantalla completa. El teclado queda anclado abajo (estética iOS de producto: reloj = historial, copiar = portapapeles) y el cierre de caja compacta el paso 1 para verse entero. El desglose de borrador es la misma rejilla que el arqueo. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

- **Calculadora y desglose de borrador se abren por botones distintos.** Ya no hay un solo FAB con pestañas de acceso. Recuentos de caja, cierre, cambio (excepto el selector de cajas), tesorería, historial y propinas llevan los dos iconos (`/icons/calculadora.png`, `/icons/desglose.png`). Inventario, horas extras y el resumen de pedido solo llevan calculadora. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).

## 2026-09-15

- **Interpretación de albaranes: perfiles versionados y revisables.** Los 16
  formatos actuales de proveedor tienen contrato determinista, fixtures y
  pruebas independientes de Docling. La interpretación queda separada de la
  evidencia, del mapeo de artículo y de K4; una duda se detiene en
  `needs_review`. [ADR-0014](../4-decisiones/ADR-0014-perfiles-versionados-interpretacion-albaranes.md).

## 2026-09-14

- **Detalle de asistencia: Horas, H Extras y Total día en una fila.** En el modal del día esas tres magnitudes viven en la misma card; ya no hay una card inferior solo para el total. Quien gestiona sigue abriendo la semana desde un botón aparte.

- **Detalle de asistencia: horas justificadas solo si hay.** En el modal del día (historial Staff, resumen semanal del mosaico y asistencia del Master) la card «Horas justificadas (computan)» no se pinta cuando el valor es cero. Quien gestiona puede añadirlas con «+ Horas justificadas».

- **Calendario de asistencia: etiquetas F/E/B/P más pequeñas.** En `/staff/history` y en el resumen semanal del mosaico Staff, Festivo / Enfermo / Baja / Personal bajan a 7–10 px para no competir con los relojes de la celda. [TOKENS](../2-diseno/TOKENS.md).

- **Staff propinas: etiquetas cortas y desglose con «Ver».** En `/staff/propinas`, los botes pasan a «Lun - vie» y «Sáb - dom». En el último reparto, la propina va en negro; Horas, Propina y el ajuste abren el desglose con un Button «Ver» (ya no con lupa). Propina final no desglosa. En el historial, el importe de cada card es blanco.

- **Cámaras: el zoom amplía el marco, no recorta.** En `/camaras`, pellizco o rueda hacen crecer toda la zona del vídeo (borde incluido); se panea por scroll. «Pantalla completa» pide orientación horizontal cuando el navegador lo permite; el bloqueo de rotación del sistema puede seguir imponiéndose.

- **Actividades: el PDF del día vuelve a abrirse.** Una policy RESTRICTIVE de Storage pensada solo para albaranes bloqueaba el resto de buckets privados; el botón PDF del modal de un día respondía «Object not found». Queda acotada a `albaranes` y deja pasar `pavilion_activities` (y los demás) a quien ya tenía permiso. [SEGURIDAD](../3-ingenieria/SEGURIDAD.md).

- **Nombre operativo vs nombre de nómina.** `profiles.first_name` es cómo se ve a la persona en toda la interfaz; `payroll_name` es solo para gestoría cuando discrepa. Guillem Ruiz Homet pasa a mostrarse como Willy sin tocar el emparejado de nóminas. [ADR-0006](../4-decisiones/ADR-0006-pipeline-nominas-y-dashboard.md).

- **Cámaras: zoom libre en el directo.** En `/camaras` se puede ampliar el vídeo (pinch o rueda, 1×–4×) y panear sin reiniciar el stream. LIVE y el spinner quedan fijos sobre el frame. «Actualizar» usa el Button `secondary` y resetea el zoom.

- **Staff propinas: botes desde el último reparto.** En `/staff/propinas`, «Último reparto» vuelve a papel blanco; el historial flota y cada tramo es su propia card de cristal. En la cabecera, dos botones `primary` abren el mismo modal de desglose que en gestión y guardan los botes. Puede hacerlo quien ya entra en la página.

## 2026-09-13

- **El Writer cubre fichajes anteriores al alta sin romper la semilla 0.** Esas semanas se persisten como cadena aislada (`pre_alta`); el arrastre no entra en el lunes de alta. El historial de esos meses deja de fallar por proyección v2 ausente. [ADR-0001](../4-decisiones/ADR-0001-hours-engine-productor-unico.md) INV-C01.

- **Historial, tarjeta semanal y coste extra diario leen la proyección, no el motor.** El Writer guarda el arrastre saliente y el OT/€ de cada día. Abrir `/staff/history`, el mosaico Staff o el coste laboral ya no liquida. Si falta esa proyección, la pantalla avisa; no inventa un cero. [ADR-0011](../4-decisiones/ADR-0011-proyeccion-diaria-hija-y-carry-out.md). Paga [D5](DEUDA.md).

## 2026-09-12

- **Historial mensual y coste laboral: ventana corta, euros reales.** En `/staff/history` (una persona) y en coste laboral día/mes el arrastre sale del snapshot de la primera semana vista; solo se liquidan esas semanas. El extra del día deja de pintar horas como si fueran euros: reparte el importe semanal. Las cifras de extras en labor cambian a €. El equipo en historial no cambia.

- **Staff: el resumen semanal ya no recorre el histórico al abrir.** En `/staff/dashboard` (y en el modal de una persona desde horas extras) la tarjeta lee el arrastre ya guardado de esa semana, pide como mucho dos semanas de fichajes y reutiliza el resultado unos 30 s. Tras fichar o editar asistencia se vuelve a pedir. El historial mensual de `/staff/history` no cambia.

- **Perfil: el modal de Datos personales se ve entero.** El panel deja el tope del 68dvh (una medida de Albaranes, no el área visible) y usa el interior del overlay. En teléfono y escritorio la ficha —incluido el documento— cabe sin recorte; si aún no entra, el Body se desplaza y la cabecera no. [EXPERIENCIA §8](../2-diseno/EXPERIENCIA.md#8-modales), [TOKENS](../2-diseno/TOKENS.md).

- **Horas extras: los listados del dashboard leen lo ya persistido.** La columna Ext del horario, el mosaico de extras y `/dashboard/overtime` dejan de liquidar la plantilla en cada carga. Pintan el importe guardado de las semanas cerradas y reutilizan ese resultado al volver al mes o al pasar de `/dashboard` a `/master/dashboard`. La semana en curso no se calcula.

- **Cierres: la foto del día se abre en el mismo Modal oscuro.** En el detalle de cierre, pulsar Totales datáfonos o Informe TPV abre una superficie derivada `standard`/`dark` con esa sola imagen, canto blanco (`color.texto.invertido`) y `radio.superficie`. Sin carrusel ni marco de zinc. [P2](../2-diseno/PATRONES.md#p2--modal), [ADR-0007](../4-decisiones/ADR-0007-modal-superficie-derivada.md).

- **Cierres: las etiquetas del detalle del día se leen en blanco.** En el modal de detalle de cierre (`/dashboard/history`), nombres como Ventas, Venta neta y Tarjeta dejan el petróleo y usan `color.texto.invertido` sobre el envolvente oscuro.

- **Asistencia: el detalle del día pasa al azul del envolvente.** Al pulsar un día desde el resumen semanal Staff, el resumen diario Master o el historial, el modal (lista del día y ficha de la persona) usa `scheme="dark"` y las cards de valores quedan en papel blanco. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md), [P4](../2-diseno/PATRONES.md#p4--modal-de-día).

- **Home: C Inicial y Cajas Cambio ya no recargan al cambiar de pantalla.** `/dashboard` y `/master/dashboard` leen el mismo snapshot (`getTreasurySnapshot`). El importe visto se reutiliza unos 30 s al volver a la home; el spinner solo sale si aún no hay dato. Dejan de pedirse cada 30 s: se refrescan al volver a la pestaña, al enfocar y tras un movimiento de caja.

- **Asistencia: el día «No registrado» vuelve a pintarse con una cruz, no con horas.** En `/staff/dashboard` y `/staff/history`, ese tipo de turno no muestra entrada ni salida. La cruz en `color.negativo` ocupa el hueco de los fichajes. Distinto de olvidar fichar la salida, que sí conserva las horas. [P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Comunicados: el aviso de la cámara se abre en un Modal de la app.** En Perfil → Documentos → Comunicados, ese comunicado ya no abre una pestaña con la imagen: usa el Modal de sistema con la foto, el título y la card, sin Cancelar ni Confirmar.

- **Modal de día en escritorio: ventana según contenido, no pantalla completa.** La variante `day` pasa a `max-w-4xl` (nombres + escala horaria). El horario del personal deja `work` y usa `day`. Filas, franjas y horas suben por encima de `tipo.minimo`; el smartphone no cambia. [P2](../2-diseno/PATRONES.md#p2--modal), [P4](../2-diseno/PATRONES.md#p4--modal-de-día), [ADR-0008](../4-decisiones/ADR-0008-modal-backdrop-capas.md).

- **Horario desktop: las cards de sábado y domingo ya no se recortan.** En el mosaico, las semanas cerradas dejan de comerse la altura. La semana abierta reserva un mínimo para título, evento y horas, y crece si el hueco da de sí. El tamaño exterior del widget no cambia.

- **Staff: el resumen semanal de escritorio llena el hueco 5×2.** En `/staff/dashboard`, la fila de días crece hasta el pie (Horas / Pendientes / Extras / Importe). El vacío deja de quedar debajo del resumen: los fichajes ocupan el centro de la celda y H/Ex el fondo. El smartphone no cambia.

- **Horario (Admin y Master): los importes de la columna Ext flotan sobre el widget.** En `/dashboard` y `/master/dashboard`, el importe y el indicador de abono de cada semana dejan de ir en una card con fondo y se pintan directamente sobre el cristal del widget, igual que los números de día. La semana sin importe sigue vacía.

- **Horario: el horario del evento no se abrevia en Staff.** En las tarjetas de sábado y domingo de `/staff/dashboard`, la columna de horas del evento deja de truncarse con puntos. Usa el mismo ancho al contenido (`max-content` + `whitespace-nowrap`) que ya tenía Master; pax y categoría siguen cediendo el espacio que sobre.

- **Fichaje: aviso del campo de visión de la cámara en el modal de entrada.** Hasta que el trabajador confirma con éxito su primer fichaje de entrada, el modal de «Confirmar» muestra la imagen de la cámara, el título del aviso y una card explicativa. Cancelar no lo marca como leído; el siguiente toque en Entrada vuelve a mostrarlo. Tras confirmar, no reaparece en ningún dispositivo. El mismo aviso, sin Cancelar ni Confirmar, queda como comunicado en Perfil → Documentos.

- **HomeScreen desktop: el contenido interno de los widgets llena el hueco 8×5.** En `/dashboard`, `/master/dashboard` y `/staff/dashboard`, Ventas, Último cierre, Horario y el resumen semanal Staff reparte cabecera, secundaria, KPIs/días y complemento dentro del tamaño ya asignado. La plantilla exterior no cambia; el smartphone tampoco.

- **HomeScreen desktop: plantilla única 8×5 para las tres homes.** `/dashboard`, `/master/dashboard` y `/staff/dashboard` dejan de calcular su disposición de escritorio por separado. A partir de lg (1024 px) ocupan regiones de la misma retícula de 8 columnas y 5 filas; el smartphone permanece en 4×6. En Master, Albaranes deja el mosaico desktop y pasa al modal Otros (sigue en el mosaico del teléfono). En Staff, el slot libre de escritorio es Perfil, el mismo destino que el del TabBar. El estado activo del sidebar ya no usa una franja blanca lateral.

## 2026-09-10

- **Horario: el guardado del editor es atómico, verificado y sin pérdida.** El botón Guardar/Sobreescribir y Enviar persisten el día en UNA transacción (`save_schedule_day`) sobre las filas que gestiona el editor y devuelven éxito solo si la BD confirma que lo persistido coincide con lo esperado. Mientras guarda, el botón muestra «Guardando…» y bloquea guardados simultáneos; si la verificación falla, el editor NO cierra, conserva los cambios y muestra el error para reintentar. Al navegar o cerrar, no se publica y la persistencia debe confirmarse antes de continuar.
- **Horario: los turnos de empleados no visibles en plantilla ya no se borran al editar el día.** Antes, guardar el día borraba todas las filas del día y reintroducía solo las visibles; con el nuevo guardado solo se reescriben los trabajadores del editor y se conservan intactos los turnos de empleados ocultos (p.ej. `visible_in_plantilla=false`).
- **Horario: el manager ve los turnos en borrador en la lectura del día.** En el modal de día (`StaffScheduleModal`), `hhector7722@gmail.com` ve también los turnos planificados sin publicar (draft), marcados con la insignia ámbar «B» de borrador y usando su hora de borrador (columna `draft_*`). El personal sigue viendo solo lo publicado. Al volver del editor sin publicar, el cambio deja de parecer perdido. El widget de horario recarga sus turnos al cerrar el modal (nueva prop `refreshKey`).

## 2026-09-09

- **Horario (Admin y Master): carga en segundo plano de horas extras y eventos con tarjetas completas desde el inicio.** En `/dashboard` y `/master/dashboard`, las horas extra y las actividades de fin de semana cargan en paralelo en segundo plano sin esperar al estado de carga de turnos. Se estabiliza la altura mínima de las tarjetas de sábado y domingo para que existan completas con la fila «Evento» desde el primer frame y actualicen su contenido al completarse la lectura.
- **Horario y Dashboard Staff: carga desacoplada y eliminación del parpadeo de pantalla.** Se independiza la consulta de turnos de la de actividades en `StaffWeekScheduleWidget`, liberando el estado de carga en cuanto llegan los turnos y restringiendo la lectura de actividades exclusivamente al fin de semana de la semana activa. Se elimina el parpadeo de pantalla completa en `/staff/dashboard` quitando el Suspense fallback global de página, fijando el esquema de cristal oscuro por defecto en `HomeScreen` y propagando la identidad del usuario desde el servidor para evitar saltos durante la hidratación.
- **Horario: explicación contextual sobre «Añadir nota» en fin de semana.** En el modal de detalle de sábado y domingo, se muestra una card informativa compacta de fondo blanco y contorno verde que apunta con una flecha al botón «Añadir nota», explicando que se pueden indicar circunstancias puntuales para intentar adaptar el turno si es posible. Se muestra una única vez de forma global compartida entre ambos días y se registra de forma persistente.
- **Mosaicos: carga inicial estable en Admin, Master y Staff.** Los tres dashboards ya no aplican un fundido de página al montar y el selector horizontal solo anima después de un gesto o pulsación de la persona, por lo que cada ruta aparece estática desde el primer frame.
- **Horario: la semana expandida reserva su espacio antes de recibir datos.** La distribución vertical del widget ya no toma su tamaño de turnos, actividades ni horas extra; las tarjetas de sábado y domingo y la columna Ext permanecen dentro del hueco asignado durante toda la carga.

## 2026-09-08

- **Fichaje: vídeo «hernan-river» para Hernán en entrada y salida.** Se asigna el vídeo `/icons/hernan-river.mp4` a `hernang6799@gmail.com`. Se actualiza el overlay de fichaje para reproducir vídeos de relación de aspecto horizontal completos (formato 16:9) con esquinas redondeadas, sin cortes en su tamaño y con una transición de opacidad y escala más suave tanto en su inicio como en su final.
- **Fichaje: precarga y optimización de latencia en la reproducción de vídeos de fichaje.** Se ha añadido un sistema de precarga en segundo plano utilizando elementos `<video preload="auto" muted />` invisibles para cargar las piezas multimedia en caché inmediatamente al iniciar sesión. Adicionalmente, se acelera la transición de entrada a un valor ultra-sensible (300 ms) manteniendo un fundido de salida cinematográfico y suave (900 ms), eliminando cualquier tiempo de espera o pantalla en negro antes de comenzar la reproducción.

## 2026-09-07

- **Asistencia: el resumen semanal carga su estructura de forma instantánea.** En el widget de resumen de asistencia semanal (`StaffAttendanceSummaryWidget`), se implementó un esqueleto de datos locales que genera y renderiza de forma instantánea la tabla de días, la cabecera roja y los nombres de los conceptos resumen del pie (como Horas, Bolsa, Extras y Cobro). Muestra un sutil mini-spinner en la esquina superior derecha del widget mientras se descargan y cargan los datos reales.
- **Horario: el calendario del widget se muestra de forma instantánea.** En el widget de horario, se eliminó el spinner a pantalla completa que bloqueaba el renderizado de la cuadrícula durante la carga inicial. Ahora, la estructura base del calendario se dibuja de forma instantánea al montar el componente basándose en los días locales del mes actual y mostrando un sutil mini-spinner en la esquina superior derecha del widget mientras se cargan los turnos y actividades en segundo plano.
- **Horario: el detalle de día muestra las actividades aunque no haya turnos.** Se corrige el comportamiento en el modal de día (`StaffScheduleModal`): ahora la llamada a `fetchDayDetailAction` es prioritaria e independiente de si existen turnos programados o publicados para el día seleccionado. Esto evita que al pulsar sobre un día con actividades pero sin turnos (como sábados y domingos) aparezca erróneamente «Sin actividad».
- **Horario: se estabiliza el renderizado del widget en su primera carga.** Se unifica la estructura de cada semana bajo el contenedor `week-block` de flexbox para ambos modos (Master y Staff). En modo Master, la fila de días es un grid de 8 columnas plano (`grid-cols-8`) con el atributo `data-master-row="true"`. Su fondo de card de semana seleccionada se dibuja mediante un pseudo-elemento en CSS (`::before` con `right: 12.5%`), lo que previene el uso de sub-grids anidados. Esto garantiza una alineación de columnas perfecta al píxel desde el primer frame, erradicando por completo el descuadre visual y el solapamiento en la primera carga.
- **Horario: el horario del evento no se abrevia en modo Master.** En las tarjetas de expansión de fin de semana (sábado y domingo) de `/dashboard` y `/master/dashboard` (`masterMode`), la columna que muestra el horario del evento no se trunca ni se abrevia. Se utiliza un ancho basado en su tamaño real de contenido (`max-content`) y se desactivó el truncamiento de texto (`whitespace-nowrap`), garantizando que las horas sean legibles por completo.
- **Horario: se iguala el diseño de /dashboard con /master/dashboard.** Se unifica la apariencia del widget de horario (`master-horarios`) aplicando el mismo estilo, márgenes, variables CSS de espaciado y estructura `flex-col` al layout de administración (`ops-admin` de `/dashboard`), garantizando que se visualice de manera idéntica al correcto de `/master/dashboard`.
- **Horario: se oculta la fila de turno en fin de semana en modo Master.** En las tarjetas de expansión de sábado y domingo del widget de horario, se oculta la fila correspondiente a «Turno» únicamente cuando se visualiza desde el Master Dashboard (`masterMode`). Esto permite subir el bloque de «Evento» y detalles para un diseño más limpio, manteniendo el widget de Staff Dashboard sin cambios.
- **Horario: el widget muestra una única actividad priorizando pistas y duración.** El calendario del widget de horario (tanto Staff como Master) filtra las actividades diarias para mostrar únicamente una por evento de fin de semana, seleccionando con prioridad la de mayor duración que ocupe las pistas principales (P1, P2, P3 y/o P4) y resolviendo empates por orden de pista (P1 > P2 > P3 > P4). Si no hay actividades en pista, selecciona igualmente la de mayor duración.
- **Perfil: condiciones laborales y contrato se unifican en una sola card colapsable en dos columnas.** El botón «Condiciones laborales» que navegaba a otra página y la card separada «Mi contrato» se unifican para manager en una sola card en el perfil. Muestra de forma integrada las fechas de contrato (en un grid de dos columnas) y un histórico de periodos colapsados por defecto en un acordeón interactivo. Al expandir un periodo, enseña sus condiciones compactadas también en dos columnas (horas, régimen, bolsa, tarifa). Cuenta con un icono de lápiz arriba a la derecha para activar la edición inline en pantalla, ocultándose durante la edición. El resto de usuarios (staff) no ven la sección. [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).
- **Horas: al finalizar un contrato la bolsa se salda a cero.** Al cerrar el último tramo en Condiciones laborales, la semana que contiene la fecha de fin (y las posteriores) dejan de arrastrar horas pendientes: el contador «Pendientes» de la tarjeta semanal queda a 0, porque el saldo —crédito o deuda— se liquida en la nómina final. La última semana activa conserva su histórico. Regla en [dominio/HORAS](../3-ingenieria/dominio/HORAS.md).

## 2026-09-06

- **Master: la columna «Ext» del horario queda dentro del calendario sin solaparse.** El widget de horario mantiene las 8 columnas alineadas (7 días + Ext); la card de la semana seleccionada cubre solo hasta DOM y la expansión de sáb/dom se limita a las 7 primeras columnas, de modo que la columna de horas extra no se toca ni se pisa con la de domingo ni con la de la semana en curso. Los valores «Ext» se muestran en cards con fondo, vacías cuando no hay importe.

- **Master: el mosaico cambia de iconos y orden.** Desaparece el icono «H extras» del mosaico y entra «Plantilla»; «Uso app» deja el mosaico y entra «Recetas». El orden queda: C Inicial debajo de la asistencia del día, fila 5 (reservas, ingredientes, recetas, albaranes) y fila 6 (otros, cajas cambio, plantilla, cambio). El modal «Otros» pierde Plantilla y Recetas (ahora en el mosaico) y gana Uso app.

- **Master: el menú de acciones de «C Inicial» replica la forma del mini icono.** Los botones del modal pasan a ser rectángulos redondeados con radio de superficie, relleno de color y el mismo canto premium que el botón «Acción» del mosaico, con icono y etiqueta dentro.

- **Master: el widget «Último cierre» se reespacia.** La etiqueta «Último cierre» pierde el relleno y flota sobre el widget; la segunda fila de indicadores baja con más separación entre filas; crecen la fuente de los valores y sus nombres, y se amplía el hueco entre valor y etiqueta. «Ticket medio» pasa a llamarse «t medio».

- **Master: el widget de horario suma la columna «Ext».**
  El calendario del mosaico de `/master/dashboard` añade a la derecha una columna con el importe de horas extra a abonar de cada semana y un indicador de abono (círculo verde con tic = pagada, rojo con cruz = pendiente); las siete columnas del mes se compactan para que todas queden iguales. Pulsar el importe o el indicador abre el modal de detalle de la semana (importes por trabajador, marcar como pagado y totales), y pulsar una fila abre el resumen semanal de ese trabajador. Solo en el mosaico Master: `/staff/dashboard` no muestra la columna. La semana sin importe deja la celda vacía, y la card de la semana seleccionada cubre solo hasta la columna DOM, dejando la columna Ext fuera.
- **Master: el detalle de semana de horas extra lleva el abono a la cabecera.** El modal deja de mostrar las flechas de semana anterior/siguiente y el resumen de totales en el cuerpo; el coste total pasa a la cabecera como píldora —verde si la semana está totalmente abonada, roja si no— y, a su izquierda, una píldora naranja muestra el coste ya abonado solo cuando hay un abono parcial (ni vacío ni completo).

- **Master: nuevo widget «Último cierre» en la fila 2.** El mosaico de `/master/dashboard` gana un widget 4×1 con el cierre de caja más reciente —fecha, tiempo, tickets y las siete métricas de la card de `/dashboard/history` (Ventas, Venta neta, Tarjeta, Efectivo, Pendiente pago, Cobros pendientes y Diferencia), con el cero en blanco—. Enlaza a `/dashboard/history` y se actualiza en vivo al guardar un cierre. Horarios y asistencia bajan una fila (filas 3–4) y el resto del mosaico, una. La card de `/dashboard/history` y el widget comparten el mismo productor de métricas (PRINCIPIOS §3).
- **Perfil: la ficha de «Datos personales» recupera su fondo blanco.** El esquema oscuro del modal transparentaba cualquier `bg-white` del body, así que la hoja se veía azul aunque el código la pintara blanca. La ficha revierte ahora ese blanqueo (como la tabla del horario) y se muestra como hoja A4 blanca con sus textos oscuros sobre el azul del modal.
- **Perfil: Convenio y Código de Conducta muestran una miniatura del documento.** Los modales dejan de mostrar un icono sobre una tarjeta y enseñan la primera página real del PDF como imagen en miniatura; clic en la miniatura o «Abrir documento» abre el PDF.
- **Perfil: las nóminas se ordenan por fecha de periodo, la más reciente primero.** La lista del modal de nóminas deja de ordenarse por nombre de archivo y ordena por periodo (año y mes) descendente, deduciendo el mes de la columna o del nombre del archivo cuando falta; ante empate o periodo desconocido, cae a la fecha de registro.
- **Perfil: la ficha de «Datos personales» se ve como una hoja A4 sobre el azul del modal.** Sobre el fondo azul marino del modal, los datos del empleado van en una hoja blanca con sombra y separación del borde, imitando una ficha física real. Se mantienen los ajustes previos: sin cabecera petróleo, valores pequeños y sin negrita, títulos sin mayúsculas y campos vacíos sin «—».
- **Horario: la nota del día ya se guarda en modo «ver como».** El master que simula un empleado abría el modal de día desde el widget de horario, pero al guardar una nota el INSERT fallaba: la política de filas exigía `user_id = auth.uid()` y la nota se escribía con el empleado simulado. Las políticas de escritura de `schedule_day_notes` se extienden igual que la de lectura: manager/supervisor/admin pueden escribir la nota de cualquier usuario y día; el staff sigue escribiendo solo la suya.
- **Perfil: al ver otro empleado, Cambiar contraseña y Cerrar sesión se apagan en lugar de ocultarse.** Un manager que visita el perfil de otro usuario ya no pierde esas dos opciones de la rejilla: aparecen con tonalidad apagada (opacidad reducida y cursor inactivo) para indicar que no están activas, y al pulsarlas no ocurre nada. El resto de la cuenta (avatar editable, título «Mi cuenta») sigue ocultándose cuando se ve otro perfil.
- **Perfil: la ficha de «Datos personales» pasa al azul del envolvente.** El modal adopta el `scheme="dark"` de superficie azul marino, desaparece la cabecera petróleo de la ficha y su subtítulo «Ficha de datos personales». Los valores bajan de tamaño y pierden la negrita, los títulos de sección dejan de escribirse en mayúsculas y un campo sin valor se muestra vacío en lugar de «—». [TOKENS](../2-diseno/TOKENS.md), [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).
- **Perfil: «Datos personales» se ve en modo lectura.** El modal deja de abrir el formulario de edición para quien tiene permiso: todos lo ven como ficha de solo lectura, también el manager `hhector7722@gmail.com` al entrar. Solo él tiene el botón de edición en la zona derecha de la cabecera, que cambia al modo edición con Cancelar y Guardar en el pie.
- **Perfil: la ficha personal se rediseña como ficha física.** Cabecera petróleo con foto, nombre y referencia del documento; secciones Identificación, Contacto, Domicilio y Documento a dos columnas con separadores finos. El contenido se compacta para reducir el scroll. [TOKENS](../2-diseno/TOKENS.md), [SISTEMA-DE-COMPONENTES](../2-diseno/SISTEMA-DE-COMPONENTES.md).
- **Master: H. extras pasa a llamarse «H extras» y el mes respira.** La etiqueta del atajo del mosaico se escribe sin punto («H extras»), y el nombre del mes baja del borde del hueco con un margen de 4 px para no pegarse al inicio del icono.
- **Master: el icono de H extras es un calendario completo del mes.** El hueco del mosaico muestra la fila de días (L M X J V S D) y los números del mes repartidos por semanas; a la derecha de cada semana, un indicador de abono (verde con tic = semana pagada, rojo con cruz = pendiente) y el importe de las horas extra. Son 9 columnas y 5–6 filas de semana según el mes, con tipografía muy reducida para caber en el hueco.
- **Master: la asistencia del día recupera dos filas (1×2).** El hueco de una sola fila dejaba ver solo los dos primeros registros del día y el resto quedaba oculto sin indicación de scroll; con dos filas se ven todos los trabajadores que ese día tienen fichajes.

## 2026-09-05

- **Master: Cajas Cambio como dos en uno.** El widget del mosaico deja de ser una celda que abría un selector: ahora se divide en dos mini iconos, como Caja Inicial — Cambio 1 arriba y Cambio 2 abajo, cada uno con su importe sobre verde y abriendo directamente el arqueo de su caja. El modal intermedio de elección desaparece.
- **Plat Marbella: configurador visual de plato.** La ficha del menú deja de explicar el plato con el gráfico circular: ahora el cliente construye un plato de porcelana dividido en tres zonas (entrant arriba, principal y guarnició abajo) y cada elección aparece físicamente en su zona al seleccionarla. Indicador de progreso, paso automático entre tramos, resumen final con las tres elecciones y la posibilidad de editar cada una sin perder las demás. En el pedido por evento, completar el plato permite añadirlo al demanat como conjunto.
- **Perfil: «Datos personales» es una ficha de empleado.** El modal muestra nombre completo, NIF/NIE/Pasaporte, afiliación a la S.S., nacionalidad, fecha de nacimiento, domicilio, teléfono y correo, además de las imágenes del documento (delantera y trasera, cuando existen) tomadas de `/public/personal/`. Los campos nuevos viven en `profiles` y se introducen a mano. [GLOSARIO](../GLOSARIO.md), [DEUDA D29](DEUDA.md#d29--documentos-de-identidad-en-la-carpeta-pública).
- **Master: asistencia del día navegable.** El widget del mosaico ya no es la semana de plantilla, sino los fichajes de un día de todos los trabajadores. Ocupa una columna por dos filas (1×2) en la fila 2, columna 4, con la fecha en la franja roja («Miércoles 3 de septiembre», en una sola fila) y bajo ella el nombre, la entrada y la salida de cada uno. Si el día en curso no tiene fichajes arranca en el último día con registros; las flechas de la franja navegan entre días (sin pasar de hoy) y un marcador bajo la lista indica que se puede navegar. La franja abre el resumen de fichajes y un registro abre el detalle del trabajador. El horario sube una fila (filas 2–3, columnas 1–3) y Caja Inicial y H. extras bajan a la fila 4, columnas 3–4. El resumen semanal de `/staff/history` y el del mosaico Staff no cambian.

## 2026-09-04

- **Master: resumen de asistencia más limpio.** En el widget del mosaico, las horas de entrada y salida bajan un punto y se separan con «-» en lugar de «/»; desaparecen las líneas horizontales que separaban los registros de cada trabajador.
- **Horario: resumen del día en cuatro columnas.** El modal de día del widget de horario muestra el resumen del evento en cuatro columnas simétricas a lo ancho del modal —Evento, Horario, Pax y Categoria— con el valor encima de la etiqueta y ambos centrados. El resumen siempre aparece arriba; debajo va la tabla o «Sin turno».
- **Horario: solo el manager ve la tabla completa.** En el modal de día, únicamente el manager `hhector7722@gmail.com` ve la tabla con todos los trabajadores si hay al menos un turno publicado; el resto ve solo su propio turno y «Sin turno» si no tiene.
- **Horario: el modo edición repite el resumen de cuatro columnas.** El editor de día usa la misma fila Evento / Horario / Pax / Categoria con el valor encima de la etiqueta; el horario junta inicio y final en una celda (verde - rojo).
- **Horario: nota en una sola fila y centrada.** El pie del modal de día centra «Añadir nota»/«Editar nota» en todo el ancho. Una nota existente se muestra en una sola fila dentro de una card cuyo ancho se adapta al contenido, hasta el límite del ancho del modal sin cortarla.
- **Compra: confirmación y resumen en un solo paso.** El aviso «Albarán registrado correctamente» sale del paso del escáner y aparece con el resumen de la compra, justo encima del botón que la guarda. El escáner ya no parece el final del proceso.
- **Compra: pie del escáner con «Añadir hoja».** Tras fotografiar el albarán, las acciones viven solo en el pie: Atrás, Añadir hoja y Siguiente. Desaparece «Guardar»: «Siguiente» guarda el albarán y avanza al resumen en el mismo paso. [P14](../2-diseno/PATRONES.md#p14--recuento-monetario).
- **Compra: destino del cambio como cajas.** El destino del cambio se elige con las mismas cards que el desglose monetario, no con un desplegable.
- **Compra: cards del desglose a la altura del contenido.** Las cards de caja («inicial», «cambio 1»…) abrazan su contenido; el área de toque sigue midiendo 48 px ([SISTEMA-DE-COMPONENTES §Botón](../2-diseno/SISTEMA-DE-COMPONENTES.md#botón)).

## 2026-09-03

- **Horario: detalle del evento en tres columnas.** En el widget de horario de `/staff/dashboard` y `/master/dashboard`, la fila de la card de sáb/dom que muestra el horario del evento, los participantes y la categoría reparte el ancho de la card en tres columnas simétricas, con cada dato centrado en su columna.
- **Asistencia de plantilla: primer nombre en lugar de iniciales.** En `/staff/history` y en el widget de `/master/dashboard`, cuando el responsable ve los fichajes de todo el equipo, cada registro muestra el primer nombre del empleado en vez de las iniciales, a un tamaño menor y sin negrita para que el tramo horario siga siendo lo que manda. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).
- **Navtab inferior: ya no se oculta sin gesto.** La barra de navegación desaparecía al entrar en las páginas de inicio sin scrollear: la restauración de scroll, los cambios de layout y los scrolls de contenedores internos se contaban como gesto del usuario. Ahora el cromo solo responde a un scroll continuo hacia abajo sobre la página; vuelve al subir o al llegar arriba. [P8](../2-diseno/PATRONES.md#p8--navegación-inferior).
- **Notificaciones: Pere sale y entra Fernando.** Los avisos de nueva reserva y de pedido cliente (campana y push) dejan de avisar a Pere y pasan a avisar a Fernando. Destinatarios: alba, hernan, fernando, hector.
- **Horarios: los accesos de Master y Admin navegan a `/horario`.** El atajo de `/master/dashboard` y el ítem del modal «Otros» de `/dashboard` ya no abren el `StaffScheduleModal` embebido; conducen a la página de calendario, como la navtab inferior. Se retira el `StaffScheduleModal` de los dashboards Master/Admin y de la barra inferior.

## 2026-09-02

- **Cierres: cards de resumen rediseñadas.** La card del mes añade la cabecera «Mensual» y compacta la rejilla con las etiquetas pegadas al valor. La card «Resumen de ayer» pasa a llamarse «Último cierre» y muestra el cierre más reciente realizado, sea de hoy, de ayer o de hace un mes; se separa la cabecera de las dos filas de métricas.
- **Pies de acción: botones del mismo ancho.** Los botones que conviven en el pie de un Modal (o en el pie P14 de caja) se igualan al ancho del mayor, sean 2 o más, sin JS. El grupo se encoge al contenido; no ocupa el pie entero. [SISTEMA-DE-COMPONENTES §Button](../2-diseno/SISTEMA-DE-COMPONENTES.md#botón), [P2](../2-diseno/PATRONES.md#p2--modal).
- **Cierres: agosto no cuenta en el rendimiento.** Venta neta, rendimiento y ventas del resumen del mes quedan siempre alineados en la misma fila, con la etiqueta pegada al valor. El rendimiento —tanto el del resumen como el de cada día— omite agosto (mes cerrado): la comparación salta al periodo anterior.
- **Cierres: resumen de ayer en tres filas.** La cabecera queda como estaba; las métricas pasan a dos filas (ventas, venta neta, tarjeta, efectivo / pendiente pago, cobros pendientes, diferencia), distribuidas homogéneamente a lo ancho de su fila y con separación entre cabecera y primera fila de métricas.
- **Cabecera de Modal work: tinta oscura.** Los iconos y fechas de cabecera dejan el `text-white` de la era petróleo; heredan o usan zinc sobre superficie. Defensa CSS igual que en Surface. Los menús `scheme="dark"` no cambian.
- **TabBar reactiva al papel claro.** Por defecto usa el cristal de los widgets del mosaico. Si debajo hay superficie clara (`data-over="light"`), pasa al cristal del envolvente para que iconos y etiquetas se lean. [P8](../2-diseno/PATRONES.md#p8--navegación-inferior).
- **Staff propinas: cards como sáb/dom del horario.** En `/staff/propinas` dejan el blanco; usan el relleno secundario del mosaico y tinta acorde. El modal de detalle no cambia.
- **Horario: el modal de día deja el petróleo.** Cabecera de superficie, chrome en zinc y tabla sin `#36606F`; misma pieza en `/horario` y el mosaico Staff.
- **Staff: «Añadir nota» solo en el modal de día.** Sale del widget de horario; aparece en el pie de `PavilionDayModal` y abre el horario de ese día.
- **Staff: sáb/dom del widget abren el modal de día de Horario.** Misma pieza y estética que Actividades en `/horario` (`PavilionDayModal`). El valor de Evento usa el mismo tamaño de tipo que la etiqueta.
- **Cierres: resumen en dos cards, sin gráfica.** Sale la evolución diaria. Quedan el resumen del mes filtrado y el de ayer (clima, tickets, ticket medio y desglose de cobros), al ancho del calendario.
- **Agosto no genera deuda de asistencia.** En semanas staff cuyo lunes cae en agosto, el balance semanal no baja de cero (vacaciones), incluida la última semana que desborda a septiembre. Las extras por encima del contrato siguen contando. Regla en [dominio/HORAS](../3-ingenieria/dominio/HORAS.md).
- **Staff: Evento del widget de horario sale de `/horario`.** El mosaico ya no lee `shifts.activity`; usa las mismas actividades de pabellón que la vista Actividades de Horario (hora, nombre, pax, categorías).

## 2026-09-01

- **Un solo filtro de fecha.** Pulsar el mes o el icono de calendario abre el mismo `TimeFilterModal`. Sale el selector de mes petróleo de Asistencia y los pickers muertos de Ventas/Cierres. [PATRONES P7](../2-diseno/PATRONES.md#p7--filtro-temporal).

## 2026-08-31

- **Excel y PDF vuelven a descargar.** En Cierres, Ventas, Tesorería y Asistencia el menú de compartir es un Modal: el desplegable de la cabecera no recibía el toque.

- **Calendario y tabla llevan el canto de widget.** Sin borde zinc; hairline blanca y sombra como en el mosaico.

- **Ventas: cabecera de tabla como el resto de la app.** 11 px, peso 500, versales. Cuerpo sin mono.

- **Sala LIVE entra por PageScreen.** Misma plantilla y SubNav que Ventas; las mesas son la pieza de trabajo.

- **Cierres: Calendario/Tabla a la izquierda; el mes al centro.** Si el rendimiento es 0 %, no se pinta cifra.

- **Reservas: el disparador es «+ reserva», un Button.** Relleno blanco sobre el envolvente.

- **Calendario y tabla conservan su pieza blanca.** Se quita solo la ficha de PageScreen. El interior sigue blanco, con radio y sombra.

- **Cabecera y buscador vuelven al subir.** La barra superior reaparece al scrollear hacia arriba en cualquier punto. El buscador flota como el tab bar, con el mismo cristal.

- **Pestañas de vista: activa blanca, el resto al aire.** En Cierres y Ventas la pestaña elegida lleva relleno blanco; las demás muestran el envolvente y tinta invertida.

- **El cromo de scroll se esconde por pasos.** La cabecera fija se oculta al bajar. El tab bar pierde primero los nombres y luego desaparece. El buscador de PageScreen se clava arriba al volver a subir.

- **PageScreen: solo el protagonista va en blanco.** Calendario, tabla o catálogo viven en la ficha. KPI, buscador, segmented y acciones rápidas flotan en el envolvente.

- **El catálogo vuelve al papel.** Recetas, ingredientes y proveedores son área de trabajo: la rejilla de productos va en la ficha blanca. El cromo (cabecera y buscador) sigue flotando.

- **PageScreen: el catálogo no lleva ficha.** Recetas, ingredientes y proveedores se sientan en el envolvente; el blanco queda para tabla, calendario y formulario.

- **PageScreen: el cromo flota; el papel es el trabajo.** Cabecera, fechas y buscador van sobre el envolvente. La tarjeta blanca empieza en la tabla, el calendario o el catálogo.

- **Proveedores: un solo selector, con el icono de inicio.** Detalle, pedido y albarán pintan el mismo squircle y el nombre fuera. Ya no es la celda de catálogo.

- **Proveedores: el selector de pedido y el detalle usan el pack nuevo.** Ganan los logos de `/icons/prov` sobre una URL vieja de la base.

- **El sello Pagado no pisa el importe.** En el pie del resumen semanal es una columna más; Horas, Pendientes, Extras e Importe se reparte el hueco que queda.

- **Plantilla: «Ver todos» no cambia de lista.** En Admin y Master sigue la misma rejilla; el interruptor de visibilidad va pequeño en la esquina derecha de cada persona.

## 2026-08-30

- **Asistencia: la raya entre semanas se apaga en los extremos.** Roja al centro, gris como el resto de líneas al llegar a los lados.

- **Asistencia: raya roja entre semanas.** Fina, del color de L–D, entre el pie de una y el inicio de la siguiente.

- **El resumen de persona vuelve al del mosaico Staff.** Historial, mosaico y horas extras pintan esa misma semana compacta (L–D roja, pie 25 px). En asistencia las semanas se apilan con una sola franja y el radio abajo solo en la última.

- **Un solo resumen semanal.** Historial, mosaico Staff y el modal de horas extras pintan el mismo WeekSummary con los mismos datos. En asistencia las semanas se apilan: una sola franja L–D y el radio abajo solo en la última.

- **Plantilla y asistencia: «Ver todos» es el último usuario.** En el selector de `/staff/history` y en Plantilla de Admin/Master va al final de la lista. Al activarse sigue el último y pasa a «Ver activos».

- **Asistencia: sin icono de calendario ni Enviar al compartir.** El mes va sin «de» (agosto 2026) y las flechas quedan centradas en el ancho de la página.

- **Admin: en H. extras, semana e indicador se acercan al calendario.** El importe queda más a la derecha.

- **Admin: el mosaico cambia de orden.** H. extras lleva Plantilla y Albaranes a la derecha. Debajo: Cambio 1, Cambio 2, Recetas, Asistencia. Abajo: M obra, Stock, Ingredientes, Cambio.

- **Staff: H y Ex del mosaico bajan un punto.** Etiquetas y cifras, a 7 px.

- **Staff: el resumen semanal es papel blanco y franja roja.** El mosaico ya no lo pinta como cristal. El pie sube a 10 / 8 px y se queda en 25 px.

- **Staff: el resumen semanal es blanco y rojo, no cristal.** El pie sube un punto (cifras 9 px, etiquetas 7 px) y se queda en 25 px para no recortar Ex.

- **Staff: vuelve la fila Ex de cada día.** El pie del mosaico baja otra vez a 25 px para no recortarla.

- **Staff: el resumen semanal sigue en cristal.** Solo vuelve la franja L–D roja con letras blancas. No es una placa de papel.

- **Staff: el resumen semanal del mosaico vuelve a blanco y rojo.** Papel blanco y cabecera L–D roja. El resto (H/Ex abajo, tamaños, pie legible) se mantiene.

- **Staff: el pie del mosaico se lee.** Cifras y «Semana N» a 11 px; Horas / Pendientes / Extras / Importe a 8 px. H y Ex de cada día, a 8 px.

- **Staff: el pie del mosaico es barra de widget, no tabla.** Las cifras (10 px, 600) mandan; Horas / Pendientes / Extras / Importe van regulares y sin tracking. «Semana N» recula.

- **Staff: L–D del mosaico deja el rojo.** Van en tinta del cristal, sin filetes de columna. El número del día pasa a regular.

- **Staff: entrada y salida del mosaico un poco más grandes; la salida baja un punto.**

- **Staff: H y Ex del resumen semanal van al fondo de la celda, sin negrita.** Relojes siguen arriba; las cifras de H y Ex pasan a regular.

- **Staff: entrada y salida del mosaico usan la misma fuente que H y Ex.** La salida se acerca un poco a la entrada.

- **Master: Cambio 1, Cambio 2 y H. extras son widgets de cristal.** Como en Admin. Si H. extras no tiene importe, muestra un tic.

- **H. extras llega al nombre de Cambio 2.** Sin etiqueta propia, el cristal baja hasta ese pie; no se corta en el recuadro.

- **H. extras sube a las filas 3–4.** Cambio 1 y 2 van a su derecha, como widget de cristal, no como icono blanco.

- **Cambio 1 y 2 del mosaico Admin son iconos.** Solo el importe; pulsar abre el arqueo. A la derecha del calendario: Cambio e Ingredientes.

- **H. extras ya no recorta el importe.** El calendario deja hueco; el valor queda a la derecha, entero.

- **H. extras llena el hueco.** Las filas se reparte la altura; el día es un círculo. Más aire bajo el mes que entre semanas.

- **H. extras compacta las filas del calendario.** Más aire bajo el mes. Semana e importe, en regular.

- **Admin: Recetas, Asistencia, Plantilla y Albaranes en la fila 3.** H. extras baja a las filas 4–5. Las dos cajas de cambio van juntas en la última fila.

- **H. extras: Semana al tamaño del importe; el valor, a la derecha.** Un poco más de aire bajo la fecha.

- **H. extras del mosaico Admin es 3×2.** Recetas y Albaranes van a la derecha. El calendario y las semanas se compactan a la izquierda.

- **Ventas centra los KPIs si no hay ventas.** Con importe, se quedan abajo.

- **Caja inicial: Compra, Arqueo, card, Salida, Entrada.**

- **H. extras apaga los días de otro mes y añade L M X J V S D.** El calendario se compacta para esa fila.

- **El resumen de la semana Staff pierde mayúsculas; la línea de encima es más fina.**

- **Caja inicial centra el bloque y alinea la diferencia con los conceptos.**

- **La card de Caja inicial tiene la misma altura que los botones.**

- **La card de Caja inicial se ajusta al importe.** Más baja, alineada otra vez con los botones.

- **Caja inicial pierde Movimientos.** La card se alinea con los botones; la diferencia, con los conceptos.

- **Ventas del mosaico marca 7 h y 23 h.** Solo si hay gráfica. Los conceptos suben un poco del canto.

- **Ventas del mosaico: línea fina, sin gráfica vacía, KPIs abajo.** Sin tabla de tickets. La cabecera vuelve a su sitio.

- **Caja inicial y cambio recuperan el disco; el icono va en trazo.** Entrada, salida, compra, arqueo y cambiar conservan el círculo de color; el pictograma es contorno.

- **El gráfico de Ventas va encima de las cifras.** Siempre visible en el mosaico. Conceptos y valores a 11/8 px, regulares, para que quepan en el hueco.

- **Ventas del mosaico baja de peso; caja flota en trazo.** Cifras y conceptos regulares y más pequeños, con aire para el gráfico. Entrada, salida, compra, arqueo y cambiar van en contorno sobre el cristal, no en disco relleno.

- **El tab bar vuelve a ser cristal.** El envolvente va a media tinta con blur: se ve el fondo y sobre el papel no desaparece.

- **El tab bar se lee sobre el papel.** La cápsula se sienta en el envolvente, no solo en cristal blanco: sobre las PageScreens blancas no desaparece.

- **Las cabeceras de PageScreen ya no arrastran texto blanco.** Acciones, iconos y el selector de horario usan tinta de trabajo sobre el papel.

## 2026-08-29

- **Los modales de elección van en oscuro.** Proveedor, plantilla, Stock, Info, Manuales, Caja y Documentos usan el envolvente. Los de trabajo (caja, formularios, fichaje) siguen blancos.

- **Cabeceras sin negrita; selectores de sección sin petróleo.** Títulos, fechas e iconos de cabecera van en peso 500/regular. PetroleumSegmented deja de pintar marca: borde y selected neutros.

- **Las cabeceras de página y de modal dejan el petróleo.** Misma superficie que el trabajo, tinta oscura, hilo de borde. El periodo y los botones de cabecera también. La marca se queda en botones y controles, no en la franja.

- **La barra inferior se oculta al hacer scroll hacia abajo.** Vuelve al subir o al llegar arriba del todo.

- **El icono activo de la barra inferior va en trazo, sin relleno.** Blanco y semibold; la pastilla del destino se mantiene.

- **La barra inferior es el tab bar de iPhone.** Fija, 49 pt, cristal del cromo, icono 25 pt y nombre 10 pt. Sin mayúsculas, sin sombra, sin agrandar el activo.

- **Horas extras cabe en el mosaico; caja usa el hueco.** El calendario no se corta abajo. Entrada/Salida/Cambio/Arqueo crecen. Ventas y Cierres del dashboard bajan a 8 px.

- **Carta llega al canto; Stock ya no lleva placa blanca; Uso app usa su PNG.** Ventas y Cierres del mosaico bajan un punto de tipo. El resumen de la semana no va en negrita.

- **El resumen de la semana Staff se lee en el mosaico.** Semibold y tracking abierto: `font-black` a 5 px convertía PENDIENTES en una mancha. History no cambia.

- **En el mosaico oscuro la fuente de los widgets es blanca.** Nada de zinc, gris ni marca sobre el cristal. El canto sigue siendo la hairline, no el hilo del icono.

- **Todos los widgets usan el cristal de Caja cambio 2.** Blanco al 16 % + blur, sobre el marino de abajo — no un color mezclado.

- **Todos los widgets del mosaico usan el cristal de Caja cambio 2.** Marino de abajo, el mismo arriba y abajo: ya no se tiñen del azul claro del cielo.

- **El cristal del mosaico deja ver el marino.** Menos leche blanca: los de arriba ya no se encenizan sobre el azul abierto.

- **El envolvente es marino con degradado, no una losa.** Azul más abierto arriba; los widgets del mosaico son cristal claro (blanco translúcido + blur), no una placa oscura.

- **El envolvente es marino de medianoche.** Más cerrado (`#0E1A2C`), como las apps de banca oscura; el trabajo sigue en superficie clara.

- **El envolvente es azul marino.** Oscuro (`#1B2A44`), sin el violeta ni el cielo anterior.

- **El envolvente es petróleo con sombra violeta.** Oscuro y poco saturado (`#241E36`), no el morado de Trincadores ni el cielo anterior.

- **El envolvente es el morado de Trincadores.** `#2E1260`, más abierto arriba (`#5030A8`) y más cerrado abajo. La marca de pantalla no cambia.

- **El envolvente tira a azul-violeta.** Sigue siendo petróleo oscuro (`#2C3A58`), no el cielo anterior.

- **El lienzo es petróleo oscuro.** Un solo envolvente (`#2A4A56`) con degradado en todas las páginas. Las superficies de trabajo siguen claras.

- **Los widgets del mosaico se comportan como en iOS.** Cristal que toma el wallpaper, claro u oscuro según el fondo, y el contenido encima del vidrio — no pastillas de papel.

- **La barra fija ya no lleva IA ni PG.** Reservas y notificaciones quedan a la derecha.

- **Los widgets del mosaico ya no imitan al icono.** El hueco es material (leche sobre el petróleo), no un papel blanco con hilo de 2 px. Los iconos conservan el canto.

- **La semana del mosaico Staff cabe en el hueco.** Misma tarjeta de hace dos días, más compacta: el número en la esquina y los relojes debajo, sin solaparse.

- **Tras el acceso, te quedas dentro.** Un fallo de Auth (límite de peticiones) ya no borra la sesión ni te devuelve al login.

- **La semana y tesorería no dicen «No autenticado» si la cookie sigue ahí.** No preguntan a Auth en cada carga.

- **Tras el acceso, la app ya no te devuelve al login.** Las acciones de servidor (ventas, semana, tesorería) dejan de recibir la pantalla de acceso en vez de su respuesta.

- **El canto del widget se ve.** Es un hilo de 2 px sobre la tarjeta, el mismo brillo que el icono. No una máscara que iOS se come.

- **El canto del icono se sienta sobre el gráfico.** Los PNG con aire transparente se acercan al recorte para no dejar petróleo bajo el hilo.

- **Los widgets del mosaico llevan el mismo canto que los iconos.** El hilo del recuadro no es solo del atajo.

- **Los iconos nuevos llenan el recorte, sin placa.** Plantilla, Info, Carta, Albaranes, Cierre, Reservas, Rentabilidad y Proveedores no van sobre fondo blanco.

- **H. extras, sin nombre, usa esa franja como altura.** El aire hasta Caja cambio es el mismo que entre filas, no un hueco extra.

- **En Admin, Caja cambio 2 queda debajo de 1.** Los cuatro iconos van a la derecha, en 2×2. H. extras sigue en 4×2, sin la franja vacía del nombre entre las dos filas.

- **Las tres pantallas de inicio conservan su inventario.** Staff, Admin y Master no ganan ni pierden widgets: solo cambia la disposición. Master sigue con C INICIAL, H. extras y Cambio 1/2 como iconos.

- **Admin y Master montan el mismo mosaico operativo.** Ventas, Caja inicial, H. extras y Caja cambio 1/2 son las mismas ranuras. Staff sigue con Semana, Entrada y Horarios, en la misma rejilla.

- **Un widget sin nombre usa también la franja del nombre.** Con `label` el texto va debajo; si no, el hueco es del widget.

- **La pista de inicio es el icono.** El nombre va en el hueco entre filas. Ventas y Caja inicial son 4×1; H. extras 4×2; Caja cambio 2×1; Horarios 2×2. H. extras, Caja cambio y Horarios ya no llevan cabecera de otro color: el nombre va debajo.

- **Las tres pantallas de inicio son la misma rejilla.** Staff, Admin y Master usan 4 columnas y huecos de icono. Un widget ocupa 2×2, 4×2 o 4×4; no un ancho libre.

## 2026-08-28

- **Asistencia llena el recuadro.** El calendario llega a sangre; JUL 17 se lee entero. La forma la pone el atajo.

- **Recetas, Consumo y Asistencia dejan la forma en el recuadro.** El archivo es el color a sangre y el dibujo con aire. El canto es el mismo hilo que C INICIAL.

- **Recetas, Consumo y Asistencia se alejan un poco.** El color sigue a sangre; el gráfico tiene más aire. C INICIAL lleva el mismo brillo en el canto.

- **Recetas, Consumo y Asistencia se recortan como C INICIAL.** Mismo canto sobre el color, sin marco vacío.

- **Recetas deja el marco vacío.** Como en iOS: el gráfico es el icono y la sombra lo sigue. Los de placa blanca no cambian.

- **Los atajos blancos recuperan las esquinas redondas.** El recuadro recorta el PNG; Ingredientes y Carta se leen como ChatGPT en iOS, Recetas como Spotify.

- **El canto del atajo deja el recuadro blanco.** En Caja mezcla el fondo. En Recetas se sienta sobre el rojo.

- **El canto del atajo toma el color del icono.** En Caja, del blanco. En Recetas, del gráfico.

- **Los atajos se ven enteros y más separados.** Misma medida y mismas esquinas. Sin recorte ni zoom. Recetas se adapta al recuadro; Caja lleva fondo.

- **Los atajos del mosaico separan el icono y el nombre.** Misma forma redondeada para todos. Recetas llena la forma; Caja y los de objeto van sobre un fondo.

- **Los botones de sistema dejan el doble aro.** Guardar y Eliminar se leen por el color. Cancelar y los menores, un hilo suave. El volumen y el pulso se quedan. Entrada y Salida del mosaico no cambian.

- **Los botones de sistema se pulsan como Entrada y Salida.** Contorno blanco, hilo negro suave y un poco de volumen en el color. El relleno sigue compacto. Entrada y Salida del mosaico Staff no cambian de tamaño.

- **La barra fija se queda a 48 px.** Ni los 56 de antes ni los 36; el hueco hasta el contenido son 8 px.

- **La barra fija de la app baja a 36 px.** El hueco hasta el contenido sigue en 56 px: esos 20 px quedan vacíos. Logo e iconos se reducen; el toque sigue en 48 px.

- **En Horas extras del mosaico, la fila ya no escribe el rango de fechas.** Quedan Semana n y el importe; las fechas las dice el mini-calendario.

- **El saludo de la barra de la app se lee como una frase.** «Hola, …» ya no va en mayúsculas. El nombre se reduce para caber, sin puntos.

- **El título de gestión se lee entero.** En la cabecera ya no se corta con puntos: se reduce para caber.

- **Las mayúsculas quedan en las cabeceras.** Botones, «Ver más» y etiquetas de dato van en caja oración. Las siglas se mantienen.

- **El negro de Entrada y Salida queda en un trazo suave.** Sigue por fuera del blanco, sin dibujar el botón.

- **El mosaico Master deja de romperse en el teléfono en local.** En HTTP, el identificador de ventas ya no exige `crypto.randomUUID`.

- **El negro fino de Entrada y Salida se ve.** Va pegado al blanco, 1 px. Al pulsar, el color casi no cambia.

- **Al pulsar Entrada o Salida, el relleno apenas se oscurece.** Lo justo para notarlo al tocar, no a la vista.

- **El fichaje recupera un negro de 1 px por fuera del blanco.** El volumen sigue en el relleno; sin base.

- **El volumen de Entrada y Salida va en el color.** Más claro arriba y más oscuro abajo; al pulsar, el relleno se aplana. Se retira el contorno negro.

- **Entrada y Salida del fichaje se pulsan.** Borde blanco, aro negro y una base de 2 px; al tocar, bajan.

- **En Tesorería, el resumen va arriba y se busca igual que en el resto.** Ingresos, gastos, saldo actual y diferencia en una fila; sin cifra, el nombre no se mueve. Debajo, el buscador a la izquierda y Entrada, Salida y Arqueo a la derecha.

- **Albaranes vuelve a mostrar la lista al abrir.** La carga ya no espera el cruce con el stock; un fallo de lectura se avisa y no se pinta como si no hubiera documentos.

- **Con el turno cerrado, las horas se leen.** Fondo claro, cifra con horas, minutos y segundos. Entrada y Salida llevan un contorno blanco.

- **En la semana de asistencia, la celda baja de alto.** Entrada y salida van con la fecha; H y Ex debajo, con el mismo aire. Las horas personales (P) solo se ven al abrir el día.

- **El fichaje del mosaico Staff es una sola fila sobre el petróleo.** Sin tarjeta blanca. Sin fichar, solo Entrada, más baja. En turno, el cronómetro a dos tercios y Salida a un tercio. Turno cerrado, el tiempo en gris, sin destacar.

- **Asistencia usa el mismo calendario que Cierres.** El mes, el mosaico Staff y el modal de una semana en horas extras pintan la misma rejilla. Cada semana de una persona lleva el pie de Horas, Pendientes, Extras e Importe. En el mosaico Staff la semana flota sobre el petróleo, a todo el ancho, sin cabecera.

- **En Horas extras del mosaico, el importe de cada semana se lee entero y a la derecha.** Ya no se recorta.

- **H. extras en el mosaico flota sobre la cabecera.** El título va sobre el petróleo, sin pastilla ni relleno propio.

- **Los menús de acceso del modal se leen como el de proveedores.** Icono y nombre en filas y columnas, nunca en lista. Info, Documentos, Manuales, Caja y Stock van iguales, con tres columnas de mínimo.

- **En Perfil, la cabecera va atrás, foto y nombre.** La foto es pequeña, a la medida del título. Las opciones se leen en tres columnas.

- **En Asistencia, compartir abre Exportar PDF o Enviar.** El PDF es el de lo que se ve ahora; Enviar lo pasa al envío del dispositivo. Plantilla pasa a un icono de persona; con alguien filtrado, sus iniciales y la cruz sobre el círculo.

- **Horas extras en el mosaico usa la misma cabecera que Ventas.** Petróleo y compacta; el Ver más queda pequeño.

- **El calendario mensual unificado se ve como Cierres.** Misma franja, misma tarjeta, misma cabecera de días. Semana vacía, ese alto; si hay más datos, la fila crece.

- **Los calendarios mensuales miden lo mismo que Cierres.** Semana vacía, ese alto; si hay más contenido, la fila crece. Coste laboral, Consumo, Horario, Actividades y Reservas dejan de ir cada uno a su tamaño.

- **Las pantallas de gestión dejan un aire entre la cabecera y el contenido.** Ligero, el mismo en todas.

- **Consumo personal se titula Consumo.** En la cabecera ya no dice Consumo staff.

- **En la ficha de receta, Simulador es el mismo botón que el resto.** El más de añadir ingrediente baja de tamaño. La primera columna de la tabla se llama Ingredientes.

## 2026-08-27

- **La tarjeta de gestión se acaba con el contenido.** En proveedores y el resto de pantallas unificadas ya no queda un hueco blanco al final: el aire bajo la tarjeta es el de los lados, como en la ventana de elegir proveedor.

- **Las listas de personas pintan igual.** Al abrir un día de consumo, de asistencia o de coste laboral, una semana de extras o el reparto de propinas, cada trabajador es la misma fila: inicial, nombre y dato. Arriba, un resumen discreto (Fijo · Extras · Ventas y el total), sin título duplicado ni cifra enorme.

- **Cuando no hay nada que mostrar, el aviso no grita.** Gris, más pequeño y en minúsculas.

- **Los buscadores bajan de protagonismo.** Miden 32 px, con letra de 12. CAT y PROV se alinean. En la ficha de receta la foto es más pequeña.

- **Los buscadores miden 40 px, no 48.** CAT y PROV se alinean a esa misma altura.

- **En la ficha de receta la categoría sale de la pantalla y entra al editar.** Precio, FC, base y margen llevan el nombre debajo y el euro detrás; pulsar el importe abre la edición. La tabla de ingredientes usa una sola cabecera, como Precio y Elaboración.

- **La ficha de receta deja de cortar nombres y de cargar la cabecera.** Las flechas flotan, sin tarjeta; Eliminar vive en el pie de editar nombre e imagen; las raciones solo se leen junto al costo total si hay más de una; en el teléfono el precio, el FC, la base y el margen van en una fila; Recomendado y Simulador comparten línea; se añade un ingrediente desde la propia tabla.

- **Albaranes: el filtro va en la cabecera y ESCANEAR, junto al buscador.** El panel de filtrar es compacto y muestra las fechas que realmente se aplican. La lista ya no se corta en silencio a 45 días: al final, Ver más carga 20 albaranes más, del más reciente al más antiguo.

- **Una receta abre la misma ficha desde Staff y desde Admin.** Ya no hay un modal distinto para personal: pulsar una receta entra en la ficha. La categoría flota como CAT; las flechas son el botón de icono; borrar pide el mismo panel de confirmación.

- **La ficha de un ingrediente usa los mismos campos que el resto.** Nombre, categoría, merma, unidades, stock y proveedores entran por el campo de sistema; ya no se desbordan en una sola fila. Borrar pide confirmación en el mismo panel que un proveedor. Las flechas anterior/siguiente son el botón de icono, no un círculo suelto.

- **El catálogo se lee en tres columnas; el filtro ya no es una tarjeta.** Recetas e ingredientes pasan a 3 columnas; proveedores (página y pedido) siguen en 4, con la misma celda. Todos los buscadores miden la misma altura. CAT y PROV flotan sobre el fondo, sin mini-card y sin punto.

- **El buscador, el calendario de ventas y los formularios pintan igual.** Buscar es la misma lupa; elegir un día en ventas es el mismo mini-calendario; las tablas de inventario, pedido, encargo y propinas llevan la cabecera de sistema; si no hay nada se dice igual; confirmar ya no se estira; y nombre, fechas y teléfono de proveedor, carta y condiciones van en el mismo campo.

- **Una barra de cantidad, un calendario de día y el mismo vacío en todas partes.** Menos / número / más es la misma pieza; confirmar ya no se estira a todo el ancho; horas extras del Admin coincide con la pantalla; las tablas de receta, mapeo, encargo e import llevan la cabecera de sistema; elegir un día en ventana es el mismo mini-calendario; si no hay nada se dice igual; y el día de uso, web, apunte y encargo vive en la cabecera.

## 2026-08-26

- **Todos los recuentos de efectivo pintan igual.** Propinas, entradas, retiradas, arqueos, cierre, cambio, compra y el desglose de un movimiento: total abajo, Cancelar y Guardar en el pie. La fecha, cuando toca, va en la cabecera. Las cajas de cantidad se estrechan un poco para que las columnas respiren.

- **Siguiente de cerrar caja deja de ser pastilla.** El avance del cierre (y Ver resumen del arqueo) es el mismo botón compacto a la derecha, no una barra verde a todo el ancho.

- **El periodo va en la cabecera, con el mismo filtro a la derecha.** Flechas y fecha en la franja petróleo; el icono de filtro no se convierte en una cruz. Tablas y calendarios empiezan más arriba. Los botones dejan de parecer pastilla. La tabla de ventas cabe entera, más compacta, sin scroll horizontal.

- **El catálogo respira y el pie cabe en una línea.** Recetas, Ingredientes y Proveedores separan más las celdas. Las fotos de proveedor bajan al tamaño de las otras dos. Nombre y precio van en una sola fila.

- **PageScreen deja el mismo aire a ambos lados en el teléfono.** La tarjeta usa casi todo el ancho y el fondo se ve a izquierda y derecha; el contenido ya no se pega al borde derecho.

- **Recetas, Ingredientes y Proveedores pintan el mismo catálogo.** Cuatro columnas, sin tarjeta: foto y pie forman un cuadrado; la foto se encoge y el nombre o el precio se leen enteros.

- **Pantallas de gestión más bajas y más anchas en el móvil.** La franja de título mide lo mismo que la de una ventana. En el teléfono la tarjeta usa casi todo el ancho, deja ver un poco de fondo a los lados y se acaba donde acaba el contenido. El calendario cabe un poco más estrecho que esa tarjeta. Los botones de la franja van sin marco; el relleno de todos los botones abraza el texto o el icono.

- **Filtros de lista usan el mismo panel.** Categoría en Recetas y Proveedores, proveedor en Ingredientes y el modo al crear un ingrediente dejan el desplegable suelto. Pedido nuevo no tenía ese selector.

- **Un solo mapeo TPV.** Vincular artículos del terminal con recetas se hace en Recetas TPV. La pantalla antigua de administración lleva ahí.

- **Enviar un encargo usa el mismo aviso.** El aviso al enviar por enlace y los botones Guardar/Enviar del pie usan el panel y el botón del sistema.

- **Propinas e Insights usan el mismo periodo.** Flechas y etiqueta visibles; pulsar el mes abre el selector. Sale el icono «Filtrar» de Propinas y los chips Sem/Mes/Día de Insights. [PATRONES P7](../2-diseno/PATRONES.md#p7--filtro-temporal).

- **Confirmaciones nativas pasan a Modal.** Eliminar proveedor, albarán, match, encargo, tramo laboral, ingrediente de receta, estética del playground, reiniciar borrador de pedido y abrir receta desde Insights usan el mismo panel compacto que Cerrar sesión. El diálogo nativo del navegador sale de esas pantallas.

- **Foto, recorte y categorías de reporte pasan a Modal.** Ampliar una imagen (recetas, cierres), recortar el avatar y elegir categorías en Reporte usan el mismo panel que el resto de la app. La calculadora y el vídeo de fichaje siguen aparte.

- **Un solo control de periodo.** Labor, Horario, Actividades, Reservas, Consumo, Horas extras, Asistencia, Cierres, Ventas, Tesorería y Libro Mayor usan el mismo `← periodo →`. Se retira el icono «Filtrar» duplicado: pulsar el mes abre el selector. Propinas e Insights siguen con picker propio. [PATRONES P7](../2-diseno/PATRONES.md#p7--filtro-temporal).

- **Tarjeta semanal de una persona, una sola.** El mosaico Staff y el modal de horas extras pintan la misma semana que Asistencia de un trabajador (LUN–DOM, celdas, pie Horas / Pendiente / Extras / Importe). La vista de plantilla (todos los trabajadores) sigue aparte: iniciales y fichajes, sin pie de resumen. [PATRONES P6](../2-diseno/PATRONES.md#p6--tarjeta-semanal).

- **Tablas, barras de sección y overlays se juntan al sistema.** Las tablas operativas (Ventas, Tesorería, Libro Mayor, Cierres, Catálogo, Propinas) pintan el `thead` con una sola identidad. Las barras de bloque interiores (Recetas, Insights, contrato, consumo) usan la misma cabecera de sección. El overlay de recetas staff pasa a Modal. Botones de confirmar/filtro dejan el petróleo escrito a mano. Sin ADR nueva.

- **Resto de gestión entra por PageScreen.** Proveedores, Pedido nuevo, Libro Mayor, Uso de la app, Analítica web, importación de fichajes, Mapeo TPV, Revisión de actividades, Editar horario, importador de recetas, Condiciones laborales, Reporte, Propinas staff y Encargo dejan de clonar cabecera. Un cambio en el sistema las pinta juntas. Sin ADR nueva.

- **Oleada PageScreen de gestión.** Recetas, Ingredientes, Ventas, Tesorería, Asistencia, Perfil, detalle de receta, Insights, Precios desde albarán, catálogo de actividades e Importación entran por `PageScreen`. Recetas e Ingredientes muestran 4 ítems por fila. Asistencia conserva tarjetas semanales (P6), no el calendario P3. Sin ADR nueva.

- **Horas extras recupera el mini-calendario.** `/dashboard/overtime` deja la rejilla mensual P3 y vuelve a días en círculos + filas de semana (importe y pagado). Sigue en PageScreen. No es un calendario mensual.

- **Calendarios mensuales del mismo tipo, dentro de PageScreen.** Horario, Actividades, Horas extras, Consumo staff y Cierres entran por `PageScreen`. Labor y Consumo dejan las tarjetas de día sueltas: todos los calendarios mensuales de gestión usan la misma rejilla continua (P3). Horas extras deja el mini-calendario y muestra el mes completo. Sin ADR nueva.

## 2026-08-25

- **Sala LIVE deja de clonar cabecera.** `/dashboard/sala` y el radar de mesas abandonan `rounded-[2.5rem]`, italic y petróleo escrito a mano: `Surface` `page`/`block` y `EmptyState`. No es PageScreen (no es listado/detalle/formulario). Sin ADR nueva ni primitivas extra.

- **Homogenización visual visible (ADR-0010).** Labor, Albaranes, Carta, Reservas, Propinas, Caja, Staff, Eventos, Inventario y Recetas pasan a cabeceras, superficies, campos, avisos y botones del sistema. Horas extras del mosaico Admin conserva púrpura de dominio. Sin ADR nueva ni primitivas extra.

- **ADR-0010 — jerarquía visual canónica.** Las pantallas de gestión se construyen con primitivas y plantillas de pantalla, no clonando cabeceras. Nacen `Surface`, `Field`, `EmptyState`, `Notice`, `KpiStat` y `PageScreen`. Migrados Labor, Albaranes, Reservas, Propinas, Carta y el mosaico de Caja/Staff/Ventas. El resto de literales queda en [D28](DEUDA.md). [ADR-0010](../4-decisiones/ADR-0010-jerarquia-visual-canonica.md).

## 2026-08-20

- **ADR-0009 — subordinación visual del panel Modal cubierto.** Cuando hay `derived`/`system` encima, el panel base se atenúa (blur, opacity, `pointer-events-none`) sin portal ni z-index extra. Sustituye la lectura de nitidez del inferior en ADR-0008; ADR-0008 no se edita (backdrop por capa intacto). [ADR-0009](../4-decisiones/ADR-0009-modal-subordinacion.md).

## 2026-08-19

- **Button: cero icono+texto en consumidores.** Los Button con etiqueta visible ya no llevan `icon`. El contrato no cambia. Icon-only con `aria-label` sigue fuera del footer de Modal.
- **Modal `work`/`day` pasa a `max-w-6xl` (1152px).** El catálogo P2 ensancha esas dos variantes; compact, standard y amplify no cambian. Sin migrar consumidores ni tocar backdrop, capas o chrome.
- **Button: anatomía texto XOR icono.** Un Button con texto visible no lleva icono; un Button icon-only no lleva texto. No existe la combinación. Sin variante nueva ni cambio de API. Los usos actuales de icono+texto no se migran; el contrato y las pruebas los tratan como inválidos.
- **Navegación padre→hijo en Modal.** Historial explícito (`instance` + `parentInstance`), separado de layers y de la pila de Escape. Raíz: X/Escape/backdrop cierran la cadena. Hijo: ← y X/Escape/backdrop hacen pop. Cadenas conectadas: DaySummary→crear fichaje, detalle de semana→historial trabajador, detalle de propina→desglose, ficha de proveedor→edición. Sin ADR nueva: no cambia el tope de nesting de [ADR-0007](../4-decisiones/ADR-0007-modal-superficie-derivada.md).
- **Button primary = verde de confirmación.** La variante `primary` pinta con `color.positivo` (`#059669`), no con petróleo. `secondary` / `tertiary` / `destructive` no cambian de papel. Sin variante `confirmar` nueva. Los Button ya migrados heredan el contrato.
- **Corrección óptica cabecera Modal.** Título y subtítulo de la misma fila se centran por el trazo (cap), no por el em. Sin cambio de alto 36 px, inset, variantes ni layers.
- **Corrección visual TipOverride.** El modal de usuario de Propinas deja el Avatar fuera de la cabecera de 36 px y alinea el body con el inset de Albaranes (`p-4`, sin fondo gris de segunda superficie). Footer y capa `base` sin cambio.
- **Corrección visual Propinas (página y bote).** En `/propinas` la cabecera deja de partirse en móvil, los `+` de bote ya no inflan las tarjetas y la tabla gana cuerpo legible sin rediseño. El modal de entrada de dinero usa cabecera y footer oficiales; `CashDenominationForm` en `tipPool` aporta solo el desglose. Caja (`variant` por defecto) no cambia de cromo.
- **Oleada parcial Horarios / Labor / Historial.** El detalle de día de coste laboral, el detalle de semana de horas extras, el selector de mes del historial y `DaySummaryModal` (con crear fichaje `derived`) adoptan `Modal`. Los footers de exportación de historial usan `Button`. Quedan fuera `StaffScheduleModal`, `ScheduleDayEditor`, `AttendanceDetailModal`, el overlay de `WeekCard` y `QuickCalculatorModal` (residual). Sin cambio de contrato Modal/Button ni ADR.
- **Button: fondo compacto 28 px y radio propio.** El área táctil sigue en 48 px, transparente. El fondo visual compacto pasa a 28 px (12 px de tipo + `espacio.2` arriba y abajo). El radio contractual es 8 px (`espacio.2`), menor que la mitad del alto visual, para no producir píldora. `radio.superficie` (16 px) permanece en Modal. Icon-only sigue en 48×48.
- **Button: fondo compacto 36 px, no cápsula.** El área táctil sigue en 48 px. El fondo visual compacto pasa a 36 px (12 px de tipo + `espacio.3` arriba y abajo), por encima del doble de `radio.superficie`, para que 16 px produzca esquinas y no píldora. Icon-only sigue en 48×48.
- **Button: radio de superficie, no píldora.** El contrato usa `radio.superficie` (16 px), el mismo que Modal. Los footers de Modal migrados quedan en texto, sin `icon`. La prop `icon` y el icon-only siguen fuera de ese pie.
- **Oleada Ingredientes/Recetas (Fase B parcial): mapeo TPV.** El escandallo de `MappingClient` adopta `Modal` `standard`/`base`. Quedan fuera Staff detail de la lista de recetas, `ImageLightbox`, `window.confirm` y los popovers de receta/departamento.

## 2026-08-18

- **Oleada Staff/Admin (parcial) de Design System.** Los 8 atajos cuadrados adoptan `DashboardShortcut`. La confirmación de fichaje, la compra multiorigen Staff/Admin, el selector de fecha de ventas y el detalle de semana de horas extras adoptan `Modal`. El historial de trabajador se apila como `derived` sobre ese detalle. Quedan fuera la cadena Info/Manuales (bloqueo ADR-0007), `StaffScheduleModal`, `AttendanceDetailModal`, la tarjeta Horarios y el vídeo de fichaje.

## 2026-08-17

- **Modal: inset único de cabecera y subtítulo en la misma fila.** El título empieza siempre a 16 px (`espacio.4`, ref. Albaranes). Se retira el hueco simétrico de 36 px a la izquierda. Título y subtítulo van en una sola fila; el subtítulo deja la negrita pesada. La cabecera no crece de 36 px.
- **Button: fondo visual ajustado al contenido.** El área táctil sigue en 48 px. El relleno horizontal pasa a `espacio.2`. `hug` usa `fit-content`. Icon-only conserva 48×48 visual. Sin variante nueva.
- **Oleada 6 de Modal/Button: Consumo personal.** El fichaje de consumo y el orden de productos adoptan `ConsumptionBottomSheet`; el detalle de día usa `Modal` `standard`/`base`. La ración Entero/Medio queda inline en el sheet. CTAs de pie y error usan `Button`. `StaffSelectionModal` y `TimeFilterModal` siguen residuales compartidos.
- **Oleada 5 de Modal/Button: Pedidos / Proveedores.** Resumen, selector de proveedor, zoom de producto, éxito de pedido (con confirmación de envío derivada) y ficha/alta/edición de proveedor adoptan `Modal` con variante/capa/instancia. CTAs de tramitar, continuar, éxito y CRUD de proveedor usan `Button`. `QuickCalculatorModal` sigue residual compartido. El popup de categoría y el `window.confirm` de Pedido Nuevo no se tocan.
- **Oleada 4 de Modal/Button: Propinas.** Shell de bote, ajuste/sanción, confirmación de reparto y modales staff adoptan `Modal` con variante/capa/instancia; CTAs de confirmación y footers usan `Button`. `QuickCalculatorModal` y `DenominationZoomModal` siguen residuales compartidos (como en Caja). `TimeFilterModal`, `StaffSelectionModal` y `CashDenominationForm` no se tocan.

## 2026-08-16

- **Oleada 3 de Modal/Button: Perfil y documentos RRHH.** Los modales de datos personales, bancarios, contacto, menú documentos, nóminas, contrato, comunicados y PDF de empresa adoptan variante/capa/instancia y pierden overrides de radio y ancho. Cambio de contraseña y confirmación de logout pasan al `Modal` oficial con Button en footer. Condiciones laborales adoptan Button en Cancelar/Guardar/Eliminar. Fuera de oleada: `AvatarCropModal` y `StaffSelectionModal`. Se eliminan tres huérfanos sin consumidores.
- **Modal: separación contractual Header → Body.** El Body del Modal lleva `padding-top` de 12 px (`espacio.3`, ref. detalle Albaranes). No es inset completo; el consumidor no puede eliminarlo. Los wrappers con `p-4`/`p-3` quedan con aire acumulado hasta una limpieza posterior.
- **Modal: cabecera 36px y radio bloqueado.** `estructura.cabecera-modal` pasa de 72 a 36 px (norma global). El radio del panel queda fijado a `radio.superficie` (16 px); `className` no puede sobrescribirlo. Chrome de cabecera se adapta al alto sin crecer la barra. Backdrop/capas/nesting sin cambio de decisión.
- **Button: hug por defecto, táctil 48.** El ancho por defecto es hug-content con padding `espacio.3`; la altura mínima sigue en `tactil.minimo` (48 px). Se retiran `layout="fill"` de footers piloto salvo jerarquía explícita en canje single-box y avance de cierre de caja. Sin variantes nuevas.
- **Nace el contrato oficial de Button.** Variantes cerradas `primary` / `secondary` / `tertiary` / `destructive`, layout `hug`/`fill`, táctil 48 px y radio de control. El aspecto lo bloquea CSS por identidad; `ActionButton` se retira. Piloto: footers de Modal en Albaranes y Caja/Tesorería. No se migran dashboards, Navbar ni chrome de Modal.
- **Oleada 2 de Modal: Caja/Tesorería adopta el contrato oficial.** Cierre, cambio, arqueo, operaciones de caja, detalle de movimiento, libro mayor y edición de caja usan `Modal` con variante/capa/instancia; no se ensancha `max-w-2xl` a `work`. `QuickCalculatorModal` y `DenominationZoomModal` siguen legacy porque el nesting se queda en `base → derived`. No se tocan overlays de Staff/Admin ajenos a caja.
- **La gobernanza del Design System se engancha a la cadena de agentes que ya existía.** `AGENTS.md` y las reglas Cursor apuntan al inventario; la carga de contexto distingue pantalla y overlay; `modals.mdc` deja de legislar valores. Se paga la deuda de reglas de agente que legislaban sin citar el corpus. Modal, Studio y consumidores no cambian de producto.
- **Se alinea el catálogo vivo de Modal con ADR-0008.** PATRONES P2 declara `work`/`day` = `max-w-5xl`. El spike de contrato deja de citarse como fuente; sigue en investigación.

## 2026-08-15

- **Migración de Albaranes al contrato oficial de Modal.** Detalle, Evidence, LineEdit, LineMapping, proveedor, wizard, filtro y visor de imagen usan `Modal` con variantes/capas/instancias oficiales; se eliminan portales y z-index ad hoc del flujo. El carousel multi-hoja conserva `overflow-x` gestual documentado como tensión residual (no es scroll de tabla).
- **Ampliación visual del contrato Modal.** Cabecera fija 72px, anchos `work`/`day` = `max-w-5xl`, max-height 68dvh (ref. Albaranes), centrado viewport, cero scroll horizontal en shell, backdrop base `blur(8px) saturate(65%)` + `rgba(0,0,0,0.32)` y capas elevadas solo oscurecen ([ADR-0008](../4-decisiones/ADR-0008-modal-backdrop-capas.md)). Sin migrar consumidores.
- **Contrato oficial de Modal del Design System.** Se evoluciona `ui/modal.tsx` con variantes tipadas (`compact`/`standard`/`work`/`day`/`amplify`), slot Footer fijo, capas semánticas, identidad `data-*` y excepción `ConsumptionBottomSheet`. Nesting limitado a una superficie derivada ([ADR-0007](../4-decisiones/ADR-0007-modal-superficie-derivada.md)). Consumidores (Albaranes, etc.) aún no migrados.
- **Nace el piloto de Design System de pantalla.** Tokens mínimos adoptados en CSS/Tailwind y primer componente oficial `DashboardShortcut`, usado por la rejilla Master. Staff/Admin aún no migrados. Studio sin capas nuevas; el componente emite identidad estable (`data-component` / `data-variant` / `data-instance`) para lectura futura.

## 2026-08-13

- **Evidence en albaranes filtra candidatas OCR por línea.** Sin provenance, el modal solo lista filas del documento razonablemente similares a la línea seleccionada (reutiliza `nameSimilarity` del matcher con umbral de UI `0.4`); con provenance, solo la fila vinculada. Ya no se vuelcan AGUA/APEROL al abrir FRANKFURT.
- **Líneas de albarán en móvil van en una sola fila horizontal.** En smartphone se oculta el nombre OCR del proveedor y se mantienen visibles cantidad, precio e importe alineados; el escritorio conserva la composición previa.
- **Evidence en albaranes permite revisión manual de provenance.** Si una línea no tiene vínculo documental, el modal carga el OCR existente y deja confirmar la fila OCR sin tocar el mapeo de producto ni los valores operativos.

## 2026-08-10

- **Se integra la IA Diseñadora (Copiloto Creativo) en la arquitectura de Marbella Design Studio.** Convivencia entre diseño manual y asistido por IA para todas las superficies (modales, formularios, tablas, KPIs, dashboards, etc.) con selección inicial "¿Cómo quieres empezar?", generación múltiple de variantes editables y panel de chat conversacional para refinamiento continuo sin destruir variantes previas.
- **Nace Design Academy en Marbella Design Studio.** Un espacio interactivo exclusivo de aprendizaje e inspiración de patrones de producto líderes (Linear, Stripe, Vercel, Apple, Notion), con experimentación en tiempo real de densidad/contraste, estudio comparativo de decisiones de diseño y botón de translación de filosofía a Marbella OS.

---

## 2026-08-08

- **Marbella Studio se convierte en un editor visual interactivo estilo Figma/Framer/Penpot.** Se elimina la edición de JSON/JSX para ofrecer interacción directa sobre el lienzo con selección de componentes, insignias de tipo, barra flotante de acciones rápidas (mover, duplicar, eliminar), panel izquierdo de capas e inserción, y panel derecho de inspector visual de propiedades no-code.

---

## 2026-07-30

- **Las reglas de CANON que una máquina puede comprobar las comprueba una máquina.** `npm run validate:corpus` verifica catorce invariantes del corpus y falla el cambio que los rompa: se ejecuta en el hook local, que se activa una vez por clon con `npm run hooks:install`, y en integración continua. En `main`, un documento vivo que supere su caducidad **bloquea**; en una rama solo avisa, para no frenar un cambio por un documento ajeno.
- **Se declara qué parte del repositorio es conocimiento.** [`INDEXACION.md`](../../INDEXACION.md) clasifica todo directorio con markdown como corpus, derivado, satélite o ruido. Existía un motivo medido: de los 1.395 ficheros markdown del repositorio, 1.325 son copias de skills de terceros que instalan treinta herramientas de agente. Un directorio nuevo sin clasificar falla la validación.
- **Un hecho se puede citar sin copiarlo.** [ADR-0003](../4-decisiones/ADR-0003-identidad-de-afirmacion.md) formaliza los identificadores estables de afirmación, generalizando la notación que `ADR-0001` ya usaba para sus treinta y cinco invariantes de dominio. El registro está en `.generated/AFIRMACIONES.md`, y el más citado del corpus resulta ser `INV-D01`, el determinismo de la proyección, con diez citas.
- **Un documento puede declarar en qué se apoya.** [ADR-0004](../4-decisiones/ADR-0004-grafo-de-dependencias.md) añade el campo opcional `depende_de` y publica el grafo invertido en `.generated/GRAFO.md`, que responde a la pregunta que surge al cambiar algo: qué hay que revisar. La subordinación de `contratos/PROYECCION-v1` a `ADR-0001`, que solo estaba escrita en prosa, pasa a ser comprobable.
- **Se detecta la norma que vive fuera del corpus.** La validación avisa cuando una regla de herramienta de agente no cita ningún documento de Marbella OS, y cuando un documento lleva más de noventa días sin salir de `propuesto`. La primera ejecución encontró dos reglas que fijan comportamiento obligatorio de modales y de documentos imprimibles sin que eso esté escrito en ninguna parte del corpus: queda registrado en [DEUDA](DEUDA.md) como `D27`.
- **La regla del dueño único deja de ser invisible.** `npm run report:overlap` compara el vocabulario de los párrafos de documentos normativos y lista los que más se parecen. No bloquea nada: parecerse no es afirmar lo mismo. Su primera ejecución encontró que la tabla de decisiones vivía duplicada en dos índices, y se ha resuelto dejándola en uno solo.

---

## 2026-07-29

- **La rejilla de asistencia de plantilla pasa a lectura tipográfica.** En `/staff/history`, cuando el responsable ve los fichajes de todo el equipo, cada registro se lee como iniciales en negro seguidas del tramo horario: sin círculos de color, sin tarjetas con marco ni relleno para los tipos especiales, y con la hora sin minutos ni cero inicial (`08:30` se lee `8`). El tipo se comunica solo con color y palabra: entrada en verde y salida en roja para lo regular, todo en rojo si falta el registro, y **Festivo**, **Enfermo**, **Baja** o **Personal** escritos completos en lugar de las letras `F`, `E`, `B` y `P`.
- **Se crea Marbella OS**, el corpus documental oficial, en `marbella-os/`. Sustituye a la documentación dispersa de `docs/` y `context/` y establece la fuente única de verdad para producto, diseño e implementación. Su constitución está en [CANON](../CANON.md).
- **Se congela el historial anterior.** Las 1.288 líneas de `PROJECT_STATUS.md` se archivan como corpus histórico no normativo. Desde esta fecha, el historial se escribe aquí y el estado en [ESTADO](ESTADO.md).
- **Se promueve la decisión del dominio de horas a [ADR-0001](../4-decisiones/ADR-0001-hours-engine-productor-unico.md)**, con numeración global y separando explícitamente la inmutabilidad de su texto de la vigencia de su decisión.
- **Se declaran como norma de producto las reglas que vivían únicamente en la configuración de las herramientas de desarrollo**: mínimo táctil, indeformabilidad de las zonas de acción, inmunidad de zona horaria, prohibición de fallos silenciosos y regla del valor vacío. Ahora están en [PRINCIPIOS](../1-producto/PRINCIPIOS.md), [EXPERIENCIA](../2-diseno/EXPERIENCIA.md) y [CONTENIDO-Y-TONO](../2-diseno/CONTENIDO-Y-TONO.md).
- **Se publica el contrato de tokens visuales** en [TOKENS](../2-diseno/TOKENS.md), normalizando los valores que el producto ya usa. Es el paso previo indispensable para tener componentes base.
- **Se registra la deuda del producto con dueño y disparador** en [DEUDA](DEUDA.md), extraída de informes de auditoría que nadie mantenía. De los cinco hallazgos «críticos» del informe de mapeo con la realidad, cuatro ya no existían en el código: quedan documentados como prueba de que un informe con fecha no es norma.
- **El código de integración deja de ser documentación.** El extractor del punto de venta, la pasarela y los tres scripts de correo estaban versionados como archivos de texto dentro de `context/`. Ahora son código en [`integrations/`](../../integrations/README.md), con su documentación en [3-ingenieria/integraciones](../3-ingenieria/integraciones/README.md).
- **Se corrige el estado del [contrato de proyección](../3-ingenieria/contratos/PROYECCION-v1.md)**, que seguía marcado como propuesto cuando su escritor llevaba dos días siendo el único productor en producción. Es el motivo de que el front-matter con estado y fecha de revisión sea obligatorio.
- **Se desconecta la maquinaria del documento de estado antiguo**: el gancho de Cursor, el gancho de confirmación y el guion que copiaba el historial a un documento de contexto para modelos. Ese mecanismo duplicaba cientos de líneas por diseño. La regla de las herramientas de IA ahora **deriva** de Marbella OS y no puede introducir norma propia.
- **Se sanea el repositorio.** Se expulsan diecinueve guiones de depuración desechables, seis artefactos generados, dos activos sueltos, el material de referencia del sistema ajeno —a [`reference/legacy-bdp/`](../../reference/legacy-bdp/README.md)— y **1.100 archivos de documentación de terceros duplicada** en veintinueve carpetas, una por herramienta de IA. La copia canónica es `.agents/skills`, declarada en el manifiesto de instalación.
- **Se completa la capa de ingeniería** con [ARQUITECTURA](../3-ingenieria/ARQUITECTURA.md), [MODELO-DE-DATOS](../3-ingenieria/MODELO-DE-DATOS.md), [SEGURIDAD](../3-ingenieria/SEGURIDAD.md) y [CALIDAD](../3-ingenieria/CALIDAD.md), verificados contra el código y las 290 migraciones. Con ellos, Marbella OS cubre las seis capas y deja de ser solo documentación de producto y diseño.
- **Se eliminan dos puntos de acceso de depuración sin autenticar**, `api/test-db` y `api/test-db2`, alcanzables en producción porque las rutas de máquina no pasan por el guardián. El segundo usaba la clave de servicio, que ignora todas las políticas de acceso.
- **Se descubren cuatro agujeros de acceso abiertos**, registrados como [D23](DEUDA.md#d23--las-tareas-programadas-fallan-abiertas) a [D26](DEUDA.md#d26--contenedor-de-fotos-de-caja-público): tres tablas con escritura anónima desde abril, cinco funciones que exponen la facturación sin sesión, el contenedor de fotos de recuentos de caja marcado como público, y las tareas programadas que solo comprueban su secreto si la variable existe. Ninguno lo detectó nada automático; aparecieron leyendo migraciones, que es exactamente el argumento de [CALIDAD](../3-ingenieria/CALIDAD.md).
- **Se corrige [D11](DEUDA.md#d11--una-tabla-con-políticas-que-leen-el-rol-del-identificador-de-sesión) a la baja.** No son cinco tablas dependientes del identificador de sesión, es una, y existe un disparador que sincroniza el rol: el fallo real es un desfase hasta que la sesión se renueva, no un bloqueo total. Se registró con más gravedad de la que tenía y se rebaja tras verificarlo.
- **Se descubre que los tipos de la base de datos no se usan.** Hay dos definiciones del esquema en el repositorio y ninguna se importa en ningún fichero: todo el acceso a datos es sin comprobación de tipos. Registrado como [D19](DEUDA.md#d19--los-tipos-de-la-base-de-datos-no-se-usan). Se elimina además un `types_db.ts` vacío en la raíz.
- **Se fija la autoridad de las condiciones laborales.** Las tablas con vigencia temporal mandan sobre las columnas equivalentes del perfil, porque leerlas del perfil para calcular una semana pasada devuelve un resultado plausible y equivocado. Registrado como [D20](DEUDA.md#d20--condiciones-laborales-duplicadas-entre-el-perfil-y-las-tablas-con-vigencia).

---

## Antes de 2026-07-29

El historial anterior a esta fecha está congelado en [6-investigacion/archivo/2026-07-29-project-status-historico.md](../6-investigacion/archivo/2026-07-29-project-status-historico.md).

**Es material histórico y no es normativo.** Contiene 628 entradas entre marzo de 2026 y julio de 2026, con detalle de implementación, decisiones ya superadas y afirmaciones que el código ha invalidado. Se consulta para entender por qué algo es como es, nunca para saber cómo debe ser.
