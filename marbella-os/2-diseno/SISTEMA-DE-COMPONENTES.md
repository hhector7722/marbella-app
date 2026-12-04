---
documento: SISTEMA-DE-COMPONENTES
clase: vivo
estado: vigente
capa: diseno
normativo: true
precedencia: 20
responsable: propiedad del producto
revisado: 2026-10-28
caducidad: 6 meses
supersede: —
---

# SISTEMA DE COMPONENTES — Contrato

Inventario canónico de los componentes de Marbella y el contrato de cada uno. **Es contrato, no implementación**: describe qué debe hacer un componente y qué no, no cómo está escrito hoy.

Un componente que exista en el código y no esté aquí es una pieza local, no del sistema. Un componente que esté aquí y no exista en el código es una carencia declarada, y hay varias.

Las tres capas del inventario tienen contratos de rigor distinto:

- **Base** — los ladrillos. Contrato estricto por defecto; las excepciones locales se declaran expresamente.
- **Sistema** — piezas transversales con comportamiento propio. Contrato estricto.
- **Dominio** — piezas de una capacidad concreta. Su contrato lo fija la capacidad; aquí solo se declara la frontera.

---

**Excepciones visuales locales ([ADR-0024](../4-decisiones/ADR-0024-excepciones-visuales-locales.md)).** Espaciados, tamaños, colores, forma y composición mantienen el valor del sistema por defecto. Un elemento con diseño concreto distinto puede declararlo junto a su uso mediante una prop de composición o `data-design-exception="regla:motivo"`. La excepción se limita a ese elemento y esa propiedad; no requiere aprobación adicional ni cambia el contrato de los demás. Una clase local por sí sola no declara una excepción. Las comprobaciones deben aceptar el resultado de estilos compartidos y las excepciones expresas, y seguir señalando desviaciones sin declarar.

## 1. Componentes base

Los que sostienen toda pantalla. **Button, Surface, Field, SearchField, EmptyState y Notice ya existen.** La insignia de estado sigue reconstruyéndose por vocabulario de dominio (D27).

### Botón

**Propósito**: ejecutar una acción.

**Anatomía por defecto**: un único `<button>`. Texto XOR icono. Icon-only (48×48) sin etiqueta, con `aria-label` obligatorio. La composición icono + texto es excepción local explícita: `composition="icon-and-text"` junto con `exceptionReason` no vacío.

**Enforcement**: `assertButtonAnatomy` lanza en desarrollo/test ante anatomía inválida (texto+icono sin excepción declarada, icon-only sin `aria-label`, vacío sin nombre). En producción el render aplica fallback seguro (prioriza texto; no inventa UI nueva). El aspecto lo bloquea CSS `[data-component='Button']`; `className` solo admite composición externa. El chrome close/back de Modal **no** es este componente.

```text
Button
 ├── label     (texto; sin icono)
 └── icon      (icon-only; sin texto; aria-label)
 Excepción local: icon + label (composition="icon-and-text" + exceptionReason)
```

**Variantes** (cerradas; nombres de código): `primary`, `secondary`, `tertiary`, `destructive`. No existe `success`, `positive`, `emerald`, `ghost`, `danger`, `confirmar` ni quinta variante. El fill lo fija el contrato, no el consumidor:

| Variante | Token de fill | Papel |
|---|---|---|
| `primary` | `color.positivo` | Acción afirmativa: Guardar, Confirmar, Siguiente, Crear, Enviar, Generar, Aplicar, Continuar |
| `secondary` | `color.superficie.inactiva` | Cancelar, volver, cerrar |
| `tertiary` | `color.marca` | Menor jerarquía. El petróleo no pinta `primary` |
| `destructive` | `color.negativo` | Eliminar, destruir, acción irreversible |

Layout `hug` / `fill` no son variantes semánticas: el default visual es **`hug`** (ancho = contenido + padding horizontal). `fill` / ancho completo solo cuando el consumidor lo declara. El host táctil mide `tactil.minimo` (48 px) por defecto: área de toque transparente; no obliga al fondo visual. El relleno visual abraza el texto o el icono: 12 px de tipo + `espacio.1` arriba y abajo = 20 px. Padding horizontal compacto: `espacio.1`. Radio contractual del Button: 8 px (`espacio.2`), estrictamente menor que la mitad del alto visual (10 px) para dejar tramo recto, no píldora. No usa `radio.superficie` (16 px), que permanece en Modal. Icon-only conserva toque 48×48 por defecto; el relleno visual abraza el icono. El Footer de Modal usa Button de texto, sin iconos, hug por defecto. `primary` y `destructive` se reconocen por el color, sin doble aro. `secondary` y `tertiary` llevan un hilo negro suave. El relleno tiene un volumen apenas perceptible; al pulsar, se oscurece lo justo. Entrada y Salida del mosaico Staff no son este Button.

**Estados**: reposo, hover (sin scale-up), pulsado (`scale(0.95)` y un oscurecido apenas perceptible del relleno), foco visible (anillo de marca), en curso (equivale a deshabilitado + spinner a la izquierda), deshabilitado (opacity 50). El estado visual de error no se implementa en v1: el error vive en el campo o el aviso.

**Identidad**: `data-component="Button"`, `data-variant`, `data-instance` (id de negocio). El aspecto lo bloquea CSS por atributo; `className` solo admite composición externa (`flex-1`, `shrink-0`, `self-*`, posicionamiento).

**Reglas**:
- En curso, deshabilita su propia pulsación. Nunca dos efectos por dos toques.
- La variante destructiva no comparte aspecto con la principal ni se coloca junto a ella.
- Un Button con texto visible no lleva icono por defecto. Icono + texto exige `composition="icon-and-text"` y un motivo local; icon-only sigue sin texto.
- Un botón sin etiqueta necesita nombre accesible.
- El icono no va a la derecha.
- No se usa para navegar. Navegar es un enlace, aunque parezca un botón.
- El chrome close/back de Modal y Navbar no es este componente. Chrome ≠ Button. `TimeFilterButton`, `DashboardShortcut` y `TabBar` no son Button.
- **Los botones que conviven en un pie de acciones se igualan al ancho del mayor.** El grupo de acciones del pie (`footer-actions`) usa grid `1fr`: todos los `<Button>` del pie miden lo mismo, el del texto más ancho, sean 2 o N. El consumidor no declara nada; es la regla del contenedor del pie.
- El Footer de Modal no convierte los botones en `fill`; el consumidor decide. Igualar al mayor no es `fill`: el grupo se encoge al contenido, no ocupa el pie entero.
- El Footer de Modal usa Button con texto, sin iconos, hug por defecto. Un icono en ese pie necesita la misma excepción local expresa.
- El radio contractual es 8 px (`espacio.2`). No píldora: el radio es menor que la mitad del alto visual. Distinto de `radio.superficie` del Modal. El consumidor no puede sobrescribirlo.
- `primary` pinta con `color.positivo`. El petróleo no es el fill de Guardar / Confirmar / Crear. No se inventa variante `confirmar` ni color local en el consumidor.
- La etiqueta va en caja oración. Las mayúsculas no son énfasis de Button; solo van en cabeceras ([LENGUAJE-VISUAL](LENGUAJE-VISUAL.md), [CONTENIDO-Y-TONO](CONTENIDO-Y-TONO.md)).

**Código**: `src/components/ui/button.tsx`, `src/lib/design-system/button-contract.ts`.

**Estado**: existe. Anatomía XOR por defecto, excepción icono + texto explícita y `aria-label` icon-only enforced en runtime (dev/test). Piloto footer Modal en Albaranes y Caja/Tesorería; gate global anti-`<button>` en footers con allowlist temporal. `fill` retenido solo donde hay jerarquía explícita de pie (avance de cierre de caja; canje single-box). Un `<button>` nativo con diseño de acción propio se identifica con `data-design-exception="native-business-button:motivo"`; sin declaración, el gate sigue señalándolo. `ActionButton` se retiró.

### Campo de entrada

**Propósito**: recoger un dato.

**Anatomía**: etiqueta, campo, texto de ayuda o de error.

**Estados**: vacío, con contenido, con foco, deshabilitado, con error.

**Reglas**:
- Tamaño de texto suficiente para no provocar zoom automático en el móvil.
- El error se muestra junto al campo y describe qué falta, no que «hay un error».
- Los campos numéricos no muestran los controles nativos de incremento.
- Nada de lo escrito se pierde por navegar o por un fallo de red.

**Estado**: existe. `src/components/ui/Field.tsx`. El aspecto lo fija CSS (`[data-component='Field']`). El consumidor pasa el `input`/`select`/`textarea`. No cubre barras de búsqueda compactas (`SearchField`) ni steppers de denominación ([D27](../5-estado/DEUDA.md)).

### Buscador compacto (`SearchField`)

**Propósito**: filtrar una lista.

**Anatomía**: lupa a la izquierda e input. Sin etiqueta uppercase.

**Reglas**:
- No es Field. No lleva etiqueta de formulario.
- Una sola altura, bloqueada (`height` = `min-height` = `max-height` = 32 px). Tipo 12 px. El ancho lo decide el sitio.
- Radio de control. Foco de marca.
- Los filtros CAT / PROV / FC viven al lado, flotando sobre el fondo: sin tarjeta, sin borde, sin punto.

**Código**: `src/components/ui/SearchField.tsx`. El aspecto lo fija CSS (`[data-component='SearchField']`).

**Estado**: existe. Catálogos, inventario, merma, mapeo, carta, pedido, encargo, scanner, albaranes, consumo y exportes.

### Tarjeta (`Surface`)

**Propósito**: agrupar información con una responsabilidad única.

**Anatomía**: superficie con radio contractual, borde de un píxel en `block`, elevación según variante.

**Variantes** (cerradas): `page` (superficie de trabajo sobre el envolvente; radio.superficie + elevacion.pagina), `block` (agrupación interior; radio.control + elevacion.superficie). No es un Card universal: no hay `hover`, `selected` ni slots de negocio. Una tarjeta pulsable de dominio (KDS, plato) no es esta pieza.

**Reglas**:
- Una tarjeta, una pregunta.
- Si es pulsable, toda su superficie lo es — y entonces es de dominio, no `Surface`.
- No anida `page` dentro de `page`: dentro de una `page` se usa `block` o zonas hundidas.

**Código**: `src/components/ui/Surface.tsx`.

**Estado**: existe. Piloto: `PageScreen`, dashboard caja/ventas, Staff (semana y fichaje), matriz de propinas, Sala LIVE. En `/staff/propinas`, `staff-propinas-last` es papel blanco (`color.superficie`); cada `staff-propinas-history-entry` usa `--home-widget-fill-secondary` y tinta invertida, igual que las cards de sáb/dom del widget de horario. El modal de detalle del reparto sigue en papel.

### Insignia de estado

**Propósito**: comunicar un estado con una palabra.

**Reglas**:
- Color **y** texto. Nunca solo color.
- Vocabulario cerrado por capacidad; no se inventan estados nuevos en la pantalla.

**Estado**: sin componente.

### Estado vacío

**Propósito**: explicar por qué no hay nada y qué hacer.

**Variantes**: nada todavía, nada que coincida, no se pudo cargar.

**Reglas**: las tres variantes son obligatoriamente distinguibles, según [EXPERIENCIA §7](EXPERIENCIA.md#7-vacío). La tercera se comporta como un error. El aviso es secundario: gris, 12 px, sin mayúsculas. No compite con el contenido.

**Estado**: existe. `src/components/ui/EmptyState.tsx`. Variantes `none` / `mismatch` / `error`. La de `error` usa `role="alert"`.

### Fila de documento (`DocumentListRow`)

**Propósito**: abrir un documento de perfil en una lista (nómina, comunicado, contrato). Familia canónica cerrada; **no** es un ListRow genérico ni un SelectionOption.

**Anatomía**:
```
host (`<li>`)
├── open (`<button>` — acción de abrir)
│   └── body
│       ├── title (obligatorio)
│       └── subtitle (opcional)
└── trailing (slot opcional: compartir, eliminar…)
```

**Contrato**:
- Semántica de **acción** en `open` (`<button type="button">`), no de navegación fingida ni de Button de sistema.
- `instance` obligatorio (`data-instance`). Identidad: `data-component="DocumentListRow"`.
- Título: `tipo.minimo` (11 px), caja oración, `color.texto.fuerte`. Subtítulo: metadato 10 px con `color.texto.tenue` (densidad de esta familia; por debajo de `tipo.minimo` solo aquí).
- Alto mínimo de fila 56 px (≥ `tactil.minimo`). Radio `radio.control`. Espaciado `espacio.1/3/4`.
- `trailing` no conoce negocio: el consumidor pasa chrome (p. ej. compartir) y/o `Button` icon-only (eliminar).
- No hay `className` de estilo de fila: el aspecto lo fija CSS por `data-component`.
- No sustituye filas de agenda, menús con icono 48 px, albaranes multi-columna, popups de filtro ni grids de avatares.

**Estado**: existe. Piloto: `NominasModal`, `ComunicadosModal`, `ContratoModal`. Gate: la huella legacy de la fila ad hoc no debe reaparecer fuera del host.

### Segmented de borde petróleo (`PetroleumSegmented`)

**Propósito**: elegir exactamente una opción entre un conjunto pequeño y cerrado. Familia canónica de Waste, precio de receta y subnav de ventas.

**Anatomía**:
```
host (role=radiogroup)
└── option* (role=radio, exclusivas)
```

**Densidades** (cerradas, obligatorias en la API):
- `comfortable` — alto `tactil.minimo` (48 px); piloto Waste.
- `compact` — padding `espacio.1` vertical; piloto recipes y SubNavVentas (sin imponer 48 px sobre la anatomía compacta existente).

**Contrato**:
- Identidad: `data-component="PetroleumSegmented"`, `data-instance`, `data-density`.
- Selected: fondo `color.superficie.inactiva` + `color.texto.fuerte`. Reposo: `color.superficie` + `color.texto`. Hover: superficie inactiva. Sin `color.marca`. En el precio de receta (`recipe-price-location`, `recipe-price-size`) hay una excepción visual local: la opción no seleccionada usa texto gris visible y la activa conserva fondo blanco, con contorno, tinta y relieve en el mismo tono que la cabecera de la card (`--recipe-panel-chrome-fill`); nunca usa relleno negro.
- Radio del host: `espacio.2` (8 px; el shell legacy usaba `rounded-lg`, no `radio.control`).
- Tipografía de opción: 10 px, peso 500, caja oración.
- Semántica: selección exclusiva vía `value` / `onChange`. Si el consumidor navega (p. ej. Ventas → sala), lo hace en el callback; el componente no conoce el router.
- No es Button, Tab, Chip ni el segmented de track zinc (`bg-zinc-100`).
- Sin `className` de shell: geometría solo por CSS.

**Cuándo usarlo**: toggles de 2–N opciones de sección.

**Cuándo NO usarlo**: tabs underline, chips, segmented zinc (Inventario/Mapeo/Ledger), TimeFilter, CartaLangPicker, selectores de dominio (clima, SVG, listbox).

**Estado**: existe. Piloto: `WasteClient`, `recipes/[id]` (×2), `SubNavVentas`. Gate de huella legacy.

### Cifra de KPI (`KpiStat`)

**Propósito**: cifra protagonista de un dashboard (T1).

**Anatomía**: valor + etiqueta. El valor lo aporta el consumidor (p. ej. `PremiumCountUp`).

**Estado**: existe. `src/components/ui/KpiStat.tsx`. Tono `neutral` / `positive` / `negative` / `info`. Label a `tipo.minimo` (11 px); nunca 5–7 px. No cubre la tira densa del calendario mensual (P3 / Labor): esa anatomía es de dominio.

### Aviso

**Propósito**: comunicar el resultado de una acción o una condición del sistema.

**Variantes**: positivo, negativo, advertencia, informativo, crítico.

**Reglas**:
- El positivo desaparece solo; el negativo permanece hasta que se atiende.
- No tapa el dato necesario para el paso siguiente.
- No expone detalle técnico.

**Estado**: parcial. Existe la biblioteca de avisos flotantes (toasts) y el aviso embebido `Notice` (`src/components/ui/Notice.tsx`; variantes `positive` / `negative` / `warning` / `info` / `critical`).

---

## 2. Componentes de sistema

Piezas transversales con comportamiento propio y contrato estricto. **Estas sí existen.**

### Modal

**Propósito**: abrir una capa de trabajo o de confirmación sobre la pantalla actual.

**Anatomía**: capa de oscurecimiento, panel con cabecera fija, cuerpo desplazable, pie fijo de acciones (`footer`).

**Variantes**: `compact`, `standard`, `work`, `day`, `amplify`. Catálogo y anchos en [PATRONES P2](PATRONES.md#p2--modal).

**Reglas**:
- Respeta el área segura del dispositivo y usa el alto visible real, nunca el teórico. El tope de alto del panel es el interior del overlay (`min(100%, estructura.alto-modal)`): viewport visible menos padding y área segura. El contenido que no cabe se desplaza en el Body; el panel no se recorta.
- Atenúa y desactiva las barras fijas de la aplicación mientras está abierto.
- Cabecera fija (`estructura.cabecera-modal` = 36px) y pie no se desplazan; el pie no se encoge. El contenido de cabecera (título, iconos, acciones) se adapta tipográficamente; no se trunca el título por la altura. Botones de cabecera (chrome) independientes de Button, cuadrados al alto de la cabecera. La cabecera de trabajo es superficie, no franja de marca. Los overlays de **elección y menú de acceso**, el **modal de día** (horario, asistencia) y las fichas de consulta (Datos personales) usan `scheme="dark"` (envolvente bajo, tinta invertida). Los valores viven en papel (`color.superficie`). El detalle semanal de horas extra en Admin y Master usa `scheme="dark"` y comparte el acabado satinado del modal de día abierto desde el widget Horarios. El resumen superior usa tres tarjetas opacas con la composición de los KPI de Ventas: Total azul, Pagado verde y Pendiente naranja. Las filas de trabajador flotan directamente sobre el azul, sin tarjetas blancas y con tinta blanca. Tanto en el detalle semanal como en el formulario de salida se muestra solo el primer nombre de cada trabajador. Su acción «Crear salida» abre el formulario en la misma superficie azul, con importes y controles de denominaciones sobre papel. Formularios de recuento (caja, albaranes) siguen `scheme="work"` (blanco). **Excepción declarada:** el formulario de **Compra** usa `scheme="dark"`; sus campos son papel blanco (`color.superficie`) sobre el azul y se marcan con `data-element="purchase-field"`. En su fila «Caja», el concepto y los iconos comparten línea con menor separación; cada icono flota sobre el modal sin tarjeta ni anillo blanco al aportar dinero. Inicial y Cambio 1 usan sus imágenes sin marco; Inicial se muestra ligeramente menor dentro de la misma zona táctil. Los nombres aparecen completos en una sola línea, en caja oración, peso normal y tamaño compacto de 9 px en móvil como excepción local. La cuarta fila «Cambio» muestra siempre «Añadir cambio» en naranja (`color.naranja`): desactivado y atenuado si no hay vuelto, activo cuando hay que devolverlo. Abre un Modal derivado `scheme="work"` con el mismo aspecto que el desglose de una caja y acciones Guardar/Cancelar; el desglose no ocupa la pantalla principal. «Escanear albarán» abraza el texto, comparte el volumen del botón «Calculadora» y se centra en el mismo eje horizontal que «Añadir cambio».
- **Inset horizontal único de cabecera:** `espacio.4` (16 px, ref. Albaranes). Título, subtítulo y texto de cabecera empiezan en el mismo punto. El chrome de la derecha no reserva un hueco simétrico a la izquierda. `headerCompact` y `headerTitleAlign` no cambian ese inicio.
- **Título y subtítulo van en la misma fila.** El título lleva la jerarquía principal (peso 500). El subtítulo es menor y de peso medio, nunca negrita pesada. El shell centra ambos por el trazo (cap), no por el em: no flotan uno respecto al otro. Si el texto no cabe, se recorta en esa fila; la cabecera no crece por encima de 36 px.
- **Separación Header → Body:** exactamente 12 px (`espacio.3` / `estructura.modal-cuerpo-inicio`) como `padding-top` del Body. No es padding completo del Body. El consumidor no decide ni elimina esa distancia (`pt-0` en hijos no la anula).
- Radio único del panel: `radio.superficie` (16 px). El consumidor no puede sobrescribirlo con `className`.
- **`className` del panel** solo admite composición externa (flex, overflow, tipografía de tono…). `pickModalPanelClassName` descarta max-width/max-height, padding, margin, radio, sombra, fondo y z-index. Ancho y alto los fija la variante / tokens del shell. Deuda de consumidores que aún pasan tokens de shell: allowlist `LEGACY_MODAL_PANEL_CLASSNAME_ALLOWLIST` (el runtime ya filtra).
- **Inset del Body:** el shell aplica `padding-inline` + `padding-top` por defecto. Un hijo raíz con padding superior o lateral de `espacio.4` o más puede duplicarlo; el padding solo inferior no. Una composición que necesite expresamente otro inset lo declara en el hijo con `data-design-exception="modal-root-padding:motivo"`. El gate `findModalRootPaddingClassNames` acepta esa excepción local y sigue señalando los casos no declarados. No se compensa con CSS inverso.
- **Contenido visual a sangre:** `fullBleedBody` elimina solo el inset horizontal del Body cuando el contenido necesita gestionar su propia separación. El plano de Cambio usa esta opción para dar al plano un margen local de `espacio.2` (8 px) en los laterales y abajo. El recorte de la imagen y su contorno comparten un único radio `radio.superficie` (16 px), igual al del panel del modal. La separación vertical Header → Body y el inset de la cabecera permanecen contractuales; los controles dentro del Body resuelven su propia separación. En Cambio, el fondo del plano y los iconos de caja son imágenes separadas: el fondo empieza ligeramente atenuado y se atenúa más al seleccionar la primera caja; todos los iconos mantienen opacidad plena hasta que se selecciona la segunda, momento en el que solo se atenúan los no seleccionados. Inicial se desplaza ligeramente a la izquierda y Cambio 2 a la derecha; sus rótulos se sitúan algo más arriba a la misma altura, con el de Inicial ligeramente hacia la derecha y el de Cambio 2 ligeramente hacia la izquierda, y limitan su ancho para no montarse en planos estrechos. Cada caja seleccionada muestra su nombre blanco bajo la imagen redondeada del resumen superior, sin fondo ni contorno. Bajo el plano se lee en gris y tamaño de 10 px, como excepción local para esta indicación, «Selecciona las dos cajas que intervienen en el cambio.»; el aviso de diferencia de importes sigue disponible en esa zona. Las zonas pulsables conservan la selección y el zoom permite desplazar el plano. Las flechas viven en el resumen superior, fuera del plano; los dos botones verdes «Añadir cantidad» bajo las cajas seleccionadas abren el desglose de cada dirección.
- El modal «Cambios por lluvia» muestra el manual como una única imagen completa, sin reconstruir sus pasos en tarjetas o textos externos. La imagen conserva su proporción, se desplaza con el Body en pantallas pequeñas y recorta las cuatro esquinas con `radio.superficie`.
- **Footer:** acciones con `<Button>` oficial (texto, sin iconos por defecto; excepción icono + texto declarada en Button). Los botones del pie se igualan al ancho del mayor: el shell envuelve el contenido en `footer-actions` (grid `1fr`, sin JS). Un único `<Button>` no cambia. Un componente de pie con layout propio (`CashCountFooter`, total a la izquierda) no se iguala por el shell; iguala sus propios botones. Gate: ningún `<button>` nativo nuevo en `footer=`; deuda en `LEGACY_MODAL_FOOTER_NATIVE_BUTTON_ALLOWLIST`.
- **`zIndexClass`:** deprecated; allowlist vacía — uso nuevo falla test. Preferir `layer`.
- **`backdropClassName`:** deprecated salvo excepciones documentadas (`LEGACY_MODAL_BACKDROP_CLASSNAME_ALLOWLIST`: lightbox de carta). El backdrop lo posee la capa ([ADR-0008](../4-decisiones/ADR-0008-modal-backdrop-capas.md)).
- **Nesting:** máximo una superficie derivada sobre el modal base ([ADR-0007](../4-decisiones/ADR-0007-modal-superficie-derivada.md)). Backdrop por capa sin blur acumulado ([ADR-0008](../4-decisiones/ADR-0008-modal-backdrop-capas.md)).
- **Subordinación del panel cubierto:** si hay `derived`/`system` encima, el panel que no es cima recibe `data-subordinate` (blur + opacity + `pointer-events-none` en el host). Sin portal extra ni z-index manual ([ADR-0009](../4-decisiones/ADR-0009-modal-subordinacion.md)).
- **Navegación padre→hijo ≠ layer ≠ z-index ≠ pila de Escape.** <!-- af: AF-MODAL-NAV-NO-ES-LAYER --> Relación explícita: `parentInstance` + `instance`. No se infiere por cima de pila ni por layer. Un Modal puede tener padre y ser `base`; un `derived` no implica ←. `system` no es padre de navegación.
- **Historial interno por `surfaceId`**, junto a `registerModalSurface` y separado de las capas. `instance` es identidad semántica; varias aperturas simultáneas de la misma instance no comparten id interno. El consumidor sigue dueño de `open`.
- **Raíz** (sin padre vivo): no hay ←. **Hijo** (padre vivo o retorno local explícito): ← visible dentro de la cabecera, a la izquierda del título, y devuelve al modal anterior. Desde cualquier nivel, X, Escape y backdrop cierran toda la cadena y muestran la pantalla sin modales. Encima, Escape cierra primero `system`.
- `onBack` permanece para retornos locales explícitos. Si un flujo sustituye el modal padre y no lo mantiene vivo (como «Otros» de Master), la flecha puede cerrar el hijo y reabrir el nivel anterior sin registrar una relación padre→hijo en el historial. No reemplaza el historial cuando el padre sí permanece vivo.
- Cero scroll horizontal en Modal, Header, Body, Footer y tablas internas.
- **Escritorio: el espacio extra sirve para leer, no para maximizar el panel.** `work` sigue siendo el panel ancho de tablas densas. `day` se dimensiona al contenido de la fecha (nombres + escala horaria), `max-w-4xl`. La altura crece con filas y franjas legibles (`tipo.minimo`); no se estira al viewport por defecto. El scroll interno es el último recurso cuando el día no cabe en `--modal-max-height`.
- Cerrar con cambios sin guardar pide confirmación. El consumidor usa `layer="system"`, no un segundo modal de tarea.
- Las confirmaciones de acción (eliminar, reiniciar, salir de un flujo) usan `compact` + `layer="system"` + footer Button (`secondary` cancelar + `destructive` o `primary`). Composición: `src/components/ui/ConfirmModal.tsx`. No hay variante `confirm`.
- **Declara identidad estable** (`data-component="Modal"`, `data-variant`, `data-instance`, `data-parent-instance`, `data-layer`). `data-instance` es el id de negocio; la prop `instance` lo emite. `data-parent-instance` es la identidad semántica del padre de navegación, no una capa. `usageId` es un alias de implementación para telemetría, no una vía para overlays propios.
- **Portal, Escape, bloqueo de desplazamiento y backdrop los posee este componente.** El consumidor no monta otro `createPortal` de overlay, no pinta `fixed inset-0` de modal, no elige z-index numérico y no inventa un fondo.
- Si el contrato no cubre el comportamiento pedido, se para y se pregunta. No se abre un overlay paralelo.

**Excepción**: `ConsumptionBottomSheet` — hoja inferior de consumo; comparte portal/capas/Escape/scroll; no es Modal centrado ni vía libre de overlays nuevos.

**Código**: `src/components/ui/modal.tsx`, `src/components/ui/ConfirmModal.tsx`, `src/components/ui/ConsumptionBottomSheet.tsx`, `src/lib/design-system/modal-*.ts`.

**Estado**: contrato oficial + enforcement de capas, historial, filtro de `className` del panel, gates de footer/`zIndexClass`/`backdropClassName`/padding raíz. Consumidores en allowlists temporales pendientes de migración (Block 1). Overlays paralelos legacy: `LEGACY_PARALLEL_OVERLAY_ALLOWLIST` (cerrada). El contrato puede evolucionar; el cambio pasa por este documento, las ADR si la decisión es estructural, y después el código.

### Estructura de pantalla de detalle (`PageScreen`)

**Propósito**: dar a toda pantalla de gestión el mismo cromo sobre el envolvente, el mismo papel de trabajo, el mismo ancho máximo y el mismo comportamiento de desplazamiento. Es la plantilla T2/T3/T4. Lo decide [ADR-0010](../4-decisiones/ADR-0010-jerarquia-visual-canonica.md).

**Código**: `src/components/dashboard/DashboardDetailLayout.tsx` (exporta `PageScreen` y el alias `DashboardDetailLayout`).

**Reglas**:
- Título y subtítulo son obligatorios en espíritu; el subtítulo explica el alcance, no felicita. El subtítulo puede omitirse en calendarios densos (Labor, Reservas).
- El ancho máximo se elige entre valores predefinidos (`maxWidthClass`); no se escribe un radio nuevo.
- El periodo (P7) vive en la cabecera. `rightSlot` guarda acciones de alcance, no un segundo «Filtrar». En Cierres, Calendario/Tabla va a la izquierda de esa fila (`periodStartSlot`); el mes y las flechas siguen centrados.
- Buscador, CAT / PROV y segmented de vista van en `toolbarSlot`, fuera del papel. Si el buscador ya no se ve, al scrollear hacia arriba flota arriba (`data-pin`) con el cristal del tab bar. En el toolbar y en `period-start`, PetroleumSegmented: activa relleno blanco; el resto, transparente y tinta invertida.
- KPI, gráfico de contexto y acciones rápidas (Entrada/Salida/Arqueo) van en `leadSlot`, fuera del papel.
- Identidad: `data-component="PageScreen"`, `data-template` = `list` | `detail` | `form`, `data-work` = `calendar` | `table` | `catalog` | `form`. Cromo: `data-element="chrome"` / `header` / `toolbar` / `period-start` / `lead`.
- Catálogo y formulario van en `Surface` `page`. Calendario y tabla no llevan esa ficha: PageScreen deja Surface transparente. El calendario (P3) y la tabla conservan su pieza blanca con el canto de widget (hairline blanca + sombra), no un borde zinc. El consumidor no pinta `bg-white rounded-2xl shadow-2xl` ni `bg-[#36606F]` de cabecera de página.
- Las acciones de cabecera (`rightSlot`) sobre el envolvente: `Button` en tinta invertida, **sin relleno ni marco**. Excepción: el CTA `reservas-nueva` lleva relleno blanco, como la pestaña activa. El chrome de recarga nativo blanco (Albaranes) sigue siendo chrome, no Button.
- Cabecera: misma altura que el Modal (`estructura.cabecera-modal`). El título, el subtítulo y los iconos se reducen en proporción. No se recortan ni se abrevian con puntos. Tinta: `color.texto.invertido`.
- Orden de la cabecera: flecha atrás (si se muestra), identidad opcional (`titleLeading`, p. ej. avatar), título, resto. La flecha puede ejecutar `onBack` en lugar de navegar.
- En smartphone el ancho de la plantilla es el del dispositivo menos un margen (`espacio.2`) a **ambos** lados, donde se ve el fondo. El contenido no puede empujar la tarjeta contra un borde. La altura de la tarjeta sigue al contenido.
- En smartphone el calendario mensual es más estrecho que la plantilla (`espacio.2` de diferencia).

**Estado**: existe. Migrados: Labor, Albaranes, Reservas, Propinas, Carta, inventario, Recetas, Ingredientes, Ventas, Tesorería, Asistencia, Perfil, Insights, Precios desde albarán, catálogo de actividades e Importación. T1 (dashboard mosaico) no usa PageScreen: es otra anatomía.

### Barra superior de la aplicación (`Navbar`)

**Propósito**: chrome fijo de la app (logo, saludo, campanas). No es la cabecera de una pantalla.

**Código**: `src/components/Navbar.tsx`.

**Reglas**:
- Alto visible: `tactil.minimo` (48 px + área segura). Logo e iconos a esa proporción.
- Offset del contenido: `estructura.cabecera` (56 px + área segura). Los 8 px de diferencia son separación vacía (envolvente).
- El saludo («Hola, …») va en caja oración, a `tipo.minimo`. No es cabecera: no lleva mayúsculas. El nombre se reduce para caber; no se abrevia con puntos.
- Campanas de reservas y notificaciones van a la derecha. Sin botones IA ni PG.
- Chrome back ≠ Button. Táctil 48 px.

### Marco de calendario mensual (`MonthCalendarFrame`)

**Propósito**: pintar el cromo P3 de Cierres (cabecera roja de días y tarjeta blanca al 97 %). En PageScreen `work=calendar` esa tarjeta se ve sobre el envolvente con el canto de widget. PageScreen no pone otra ficha alrededor. En el mosaico Staff (`flush`) la semana va al ancho del hueco. El contenido de cada celda lo pone el dominio.

**Código**: `src/components/time/MonthCalendarFrame.tsx`.

**Reglas**:
- Lo usan Labor, Reservas, Horario, Actividades, Consumo, Cierres y Asistencia (el mosaico Staff y el modal de una semana en horas extras montan la misma pieza).
- Semana vacía: el alto de Cierres. Si el contenido no cabe, la fila crece.
- En Asistencia, cada semana de una persona lleva un pie (Horas / Pendientes / Extras / Importe). La plantilla no.
- En el mosaico Staff el marco va a ancho completo (`flush`), sin franja, sobre el petróleo. Papel blanco y cabecera roja de días. No es cristal.
- Horas extras (página) y MiniMonthCalendar no lo usan.

**Estado**: existe.

### Navegación inferior

**Propósito**: navegación principal en la aplicación instalada.

**Anatomía**: tab bar de iPhone. Isla flotante, pista 49 pt (icono 25 pt + etiqueta 10 pt). Por defecto, mismo cristal frosted que los widgets HomeScreen (`--chrome-glass-*`). Si debajo hay papel claro (`data-over="light"`), pasa al cristal del envolvente para que no desaparezca. Iconos blancos. Inactivo al 55 % blanco; activo, blanco y semibold. El icono va siempre en trazo, sin relleno. Al scrollear hacia abajo, primero se ocultan los nombres (`data-mode="compact"`); si se sigue, se oculta (`data-hidden`). Al scrollear hacia arriba vuelve.

**Identidad**: `data-component="TabBar"`. Ítem: `data-element="item"` + `data-active`.

**Reglas**: en [PATRONES P8](PATRONES.md#p8--navegación-inferior).

**Estado**: existe. `StaffBottomNav` monta este cromo. La duplicación de montaje por rol es deuda registrada.

**Código**: `src/components/StaffBottomNav.tsx`.

### Barra superior

**Propósito**: identidad, notificaciones y acceso al perfil.

**Reglas**:
- Alto visible: `tactil.minimo` más área segura. El contenido reserva `estructura.cabecera`; la diferencia es hueco vacío.
- Se oculta al scrollear hacia abajo y vuelve al scrollear hacia arriba, también al fondo de la página.
- Se atenúa con modal abierto.
- Los avisadores de notificación muestran cantidad, no solo presencia.

**Estado**: existe.

### Indicador de espera

**Propósito**: comunicar que algo está en curso.

**Reglas**: atenuación cíclica, nunca a pantalla completa por un dato secundario. Preferir el armazón de contenido antes que el indicador.

**Estado**: existe.

### Reloj y cronómetro de jornada

**Propósito**: mostrar la hora actual y el tiempo trabajado en curso.

**Reglas**:
- El cronómetro cuenta desde el fichaje de entrada real, no desde que se abrió la pantalla.
- Ambos se actualizan sin provocar redibujado de la pantalla que los contiene.
- La hora es la del negocio.

**Estado**: existen como dos piezas.

### Cifra animada

**Propósito**: dar peso perceptivo a una cifra protagonista al aparecer.

**Reglas**:
- Solo en cifras protagonistas de tarjeta. Nunca en tablas ni en listas.
- La animación no retrasa la lectura: el valor final se alcanza en menos de un segundo.
- Se respeta la preferencia de movimiento reducido.

**Estado**: existe.

### Celda que se ajusta

**Propósito**: encajar texto en un espacio fijo reduciendo su tamaño antes que truncarlo.

**Reglas**: **nunca corta una cifra**. Tiene un tamaño mínimo por debajo del cual deja de reducir y el contenedor debe crecer o el diseño está mal.

**Estado**: existe. Es la pieza que hace posible la densidad del calendario mensual.

### Avatar

**Propósito**: identificar a una persona.

**Reglas**: sustituto con iniciales cuando no hay imagen. Nunca un hueco roto. Forma circular siempre.

**Estado**: existe.

### Visor con acercamiento y ampliación de imagen

**Propósito**: leer un documento o una imagen en detalle.

**Reglas**: superficie propia, no imagen grande en el flujo. Salida siempre visible. Gesto acompañado de control.

**Estado**: existen como dos piezas.

### Recarga por gesto

**Propósito**: refrescar una lista tirando hacia abajo.

**Reglas**: es un atajo, no el único mecanismo. Un panel en vivo se actualiza solo.

**Estado**: existe.

### Ampliación de recuento y calculadora rápida

**Propósito**: apoyar el recuento de efectivo y el cálculo puntual sin salir de la tarea.

**Reglas**: el acceso es por **dos botones de texto en la misma fila, centrados como pareja**: «Desglose» y, a su lado, «Calculadora». No llevan imagen ni icono. Desglose usa el botón secundario (el de «Atrás»). Calculadora usa el botón primario (el de «Guardar»). Sobre el fondo oscuro del modal llevan el mismo volumen: hilo, brillo superior y sombra. Cada superficie declara cuáles monta. Recuentos de caja, cierre, cambio (salvo el selector de cajas), tesorería, historial de cierres y propinas montan los dos. Inventario, detalle de semana de horas extras y resumen de pedido montan solo calculadora, centrada. El selector de cajas del cambio no monta ninguno.

La herramienta **no es una capa Modal**. Es un panel simultáneo: el modal o la página padre siguen usables, no se subordinan ni se cubren con backdrop. En móvil y para Desglose, el panel es inferior; el overlay de Modal cede `--quick-tool-inset` y alinea el panel al canto de la herramienta. En escritorio (desde 1024 px), solo la calculadora se presenta a la derecha, centrada en vertical, con 22 rem de ancho y el espacio lateral reservado por `--quick-calculator-side-inset`; no reduce el alto útil. La calculadora lateral muestra el visor, los controles y las cuatro filas completas sin desplazamiento; el cuerpo se ajusta al contenido y las teclas al alto disponible. Solo la lista de historial puede desplazarse. Cuando el contenido cabe (cierre de caja, paso 1), se compacta para verse entero. Escape cierra primero la herramienta.

La fila queda **fuera del recuadro y debajo de él**, en el marco del modal, en el flujo, con el aire de `espacio.2`. No es una capa fija medida desde el canto: así no puede tapar el pie. No es cromo de Modal y **no resta ancho**. El diálogo cede el alto de la fila. Si la herramienta no vive en un modal, la misma fila se sienta sobre la TabBar (`--quick-fab-lift`). Con el panel abierto, la fila se retira: no se ve y no tapa teclas ni rejilla. Un chevron sutil (V) en el canto superior, de 48 px de toque, minimiza el panel y la devuelve.

La calculadora usa la lógica de la calculadora básica de iOS. Mientras se escribe, el visor grande muestra la operación completa (`6×6`). Tras `=`, esa operación queda en gris encima y el resultado ocupa el visor grande. El resultado no aparece al teclear el segundo operando: aparece al pulsar `=` o al pulsar el siguiente operador, que cierra la operación pendiente. Pulsar otro operador sin haber escrito un número nuevo solo cambia el operador. `=` repetido repite la última operación. `%` en una suma o una resta toma el tanto por ciento del acumulado; en una multiplicación, una división o sin operación, divide el número en curso entre cien. Dividir entre cero muestra «Error». El teclado sigue la imagen de producto: teclas pastilla (anchas, no círculos) de 48 px de alto. Las dos columnas de la derecha son, de arriba abajo: AC y borrar; % y ÷; × y −; + e =. El resto son números, ⁺⁄₋ y coma. Los operadores van en naranja. El operador pendiente se marca con fondo blanco. El reloj oculta las teclas y muestra el historial de cálculos; copiar pone el valor en curso en el portapapeles. La estética iOS de este teclado es excepción explícita de producto: no usa tokens de petróleo. El desglose de borrador reutiliza `DenominationCountGrid` (el mismo del arqueo), compactado a cinco columnas y a la misma altura que la calculadora. No tiene pie: el total ocupa la celda a la derecha de la moneda de 1 céntimo, en la fila y a la altura de las cajas de cantidad, y si es cero se muestra en blanco. A su derecha, «Nuevo» es el botón primario, abraza la palabra y lleva hilo, brillo y sombra. Pone todas las cantidades a cero. El borrador se guarda en el dispositivo y vuelve a aparecer al abrir el desglose; cerrar el panel no lo borra. El recuento de caja no usa esa densidad.

**Estado**: existe (`QuickCashTools`). No se registra en la pila Modal. `DenominationZoomModal` sigue residual por el techo `base → derived`.

---

## 3. Componentes de dominio

Cada capacidad tiene sus piezas propias: cierre de caja, albaranes, carta, cocina, propinas, recetas, reservas, pabellón, horarios, consumo, tesorería, encargos, analítica. En el detalle de recetas, el enlace «Ver producción» (o el nombre de la elaboración cuando hay varias) situado bajo la fotografía usa excepcionalmente contorno y texto blancos sobre el fondo oscuro, para garantizar su lectura; el icono hereda el mismo blanco. No altera otros botones del detalle.

**Frontera**: una pieza de dominio puede usar componentes base y de sistema; **nunca al revés**. Un componente de sistema que conozca una regla de negocio está mal ubicado.

Su contrato lo fija la [especificación de su capacidad](../1-producto/capacidades/). Este documento solo gobierna que respeten los tokens, los patrones y las leyes de experiencia.

### Atajo de dashboard (`DashboardShortcut`)

**Propósito**: acceso táctil a una capacidad desde los dashboards (rejilla de iconos).

**Anatomía**: host transparente → iconBox (misma forma redondeada para todos) → asset; text como pieza hermana **debajo**, nunca dentro del icono. Badge y `children` métricos son accesorios de instancia, no variantes.

```text
host (transparente)
 ├── iconWrap
 │   ├── iconBox  (forma única; con relleno, el fondo lleva el mismo radio)
 │   │   └── asset (PNG, Lucide o cifra, entero)
 │   └── rim      (hilo de la misma silueta, hermano del recuadro)
 └── text         (nombre, fuera del icono)
```

**Relleno del icono** (`data-plate`, no es variante estructural):
- Todos los recuadros miden lo mismo y usan el mismo `radio.superficie`.
- La imagen se ve **entera** cuando va sobre placa (`object-fit: contain`). Sin relleno, llena el recorte del sistema.
- `bleed` — el gráfico es el icono (Recetas, Consumo, Asistencia). El color llega al borde del archivo; el dibujo lleva aire. El recorte no acerca el gráfico.
- `fill` — el gráfico no puede ser la forma; un fondo opaco la completa (Caja, objeto 3D, Lucide, cifra).
- El hilo es el mismo canto para `fill` y `bleed`. No es el aro de Entrada/Salida.
Si no se declara: `bleed` cuando hay `img`; `fill` si no.

**Variantes** (cerradas, estructurales): `icon-text`, `icon-card-text-outside` (**default**), `separated`, `icon-only`, `text-only`. Se resuelven a propiedades independientes de composición; no existe el enum legacy `composition`.

**Identidad**: `data-component="DashboardShortcut"`, `data-variant`, `data-instance` (id de negocio, p. ej. `asistencia`). El label visible no forma parte de la identidad. `data-studio-target` (`bg` / `asset` / `text`) se conserva para compatibilidad con Marbella Studio.

**Estado**: existe. Consumidores: rejilla Master, Staff y Admin. El mosaico pinta el atajo sobre el petróleo: el nombre usa `color.texto.invertido`. El atajo vive en `HomeScreen`; no define la rejilla.

**Código**: `src/components/dashboards/DashboardShortcut.tsx`.

### Inicio (`HomeScreen`)

**Propósito**: una sola disposición de pantalla de inicio para Staff, Admin y Master. Recrea el Springboard del iPhone.

**Anatomía**: smartphone 4 columnas × 6 filas. Escritorio (lg+) 8 columnas × 5 filas, la misma plantilla para Staff, Admin y Master. La pista es el squircle del icono. El nombre (atajo o widget) vive en el hueco entre filas, no dentro de la pista. Un 2×2 iguala dos iconos + el gap del medio. En smartphone, la home Master puede ocupar una séptima fila cuando la asistencia se despliega: el mosaico es 4×7 en ese estado. En escritorio la asistencia Master no despliega el grid: ocupa las dos columnas de accesos de la fila 1. Las tres homes se recorren en una pista (Admin → Master → Staff): en smartphone deslizando; en escritorio, con desplazamiento horizontal o pulsando los indicadores. El gesto no sustituye a los indicadores.

| Tamaño | Huecos | Equivalente iOS |
|---|---|---|
| `icon` | 1×1 | app |
| `small` | 2×2 | widget pequeño |
| `medium` | 4×2 | widget mediano |
| `large` | 4×4 | widget grande |
| `wide` | 4×1 | una fila entera |
| `half` | 2×1 | media fila |
| `panel` | 3×2 | widget de tres columnas (H. extras en Admin) |
| `tile` | 1×1 | widget de una celda (Cambio 1/2 en Admin) |
| `tall` | 1×2 | widget de una columna y dos filas |

El widget no elige un ancho libre: entra en la misma retícula. Las tres homes usan el mismo lienzo, el mismo hueco y el mismo aire. En smartphone no hay 7 u 8 columnas. En escritorio (lg+) sí: una plantilla única de 8×5; el contenido ocupa regiones de esa retícula, no se redistribuye con flex-wrap ni con columnas distintas por página. `label` en el slot pinta el nombre bajo el hueco. Sin `label`, el widget mide lo mismo que icono + nombre. Entre filas, después de los nombres, hay el mismo aire que entre columnas. El hueco del widget **es material de sistema** (cristal que toma el wallpaper; claro u oscuro según el fondo; el contenido vive en el vidrio). En oscuro la fuente del contenido es blanca: no zinc, no gris, no marca. Un solo canto: hairline del cristal, no el hilo de 2 px del icono. El canto del icono (`data-element="rim"`) sigue en `DashboardShortcut`. El pie de la semana Staff en el mosaico baja el peso (600, no 900) para que PENDIENTES se lea. Admin monta `OpsHomeScreen` (Ventas, Último cierre, Horario 3x2 con C inicial y Plantilla a la derecha, M obra/Stock/Recetas/Albaranes en la fila 5, y Otros/Asistencia/Cajas cambio/Ingredientes en la fila 6). En escritorio Admin usa la plantilla 8×5: Último cierre ocupa las columnas 1–2 y filas 1–2; Ventas ocupa las columnas 3–4 y filas 1–2; Horarios ocupa las columnas 1–4 y filas 3–5. El acceso «Ventas» situado en la cabecera del widget de `/dashboard` usa el tamaño y la tipografía del mismo acceso de `/master/dashboard` en smartphone, y gana tamaño y peso en escritorio, conservando su fondo verde exclusivo de Admin y el enlace a `/dashboard/ventas`. Los otros veinte huecos muestran accesos alineados por celda; C Inicial y Cajas Cambio tienen exactamente el tamaño de los otros iconos y Web solo se muestra dentro de Otros. Master monta Ventas (4×1, fila 1), el widget «Último cierre» (4×1, fila 2: el cierre más reciente, con la misma magnitud que la card de `/dashboard/history`), la asistencia del día en curso y Horarios sobre la misma `HomeScreen` (asistencia 1×1, del tamaño de icono+nombre, en la fila 3, columna 4; horarios 3×2 en las filas 3–4, columnas 1–3), sus atajos (Caja Inicial como dos en uno — importe verde que abre movimientos y Acción naranja que abre Entrada/Salida/Compra/Arqueo —, Cajas Cambio también como dos en uno: un mini icono por caja, Cambio 1 arriba y Cambio 2 abajo, cada uno con su importe sobre verde y abriendo el arqueo de su caja) y el acceso «Otros», que abre un modal con accesos adicionales: Stock (que abre Inventario, Mermas, Stock y Proveedores), web, carta, consumo, M obra, Compra, cierre, propinas, uso app, rentabilidad, Info, Altas y Vitrina. En «Otros», Stock usa la imagen de Proveedores; Info y Altas hacen que su imagen alcance el contorno del icono. Los modales abiertos desde «Otros» muestran ← y vuelven a «Otros»; en Info, Manuales, TPV, Horno y los visores, ← vuelve al nivel inmediatamente anterior. En escritorio Master usa la misma plantilla 8×5: Ventas ocupa las columnas 3–5 y filas 1–2; Último cierre ocupa columnas 1–2 y filas 1–2; Horarios ocupa columnas 1–4 y filas 3–5; el acceso vivo Registros (asistencia) ocupa una celda 1×1 en la primera fila, con la misma geometría y escala de icono que los demás accesos. Albaranes mantiene un hueco en el mosaico de escritorio. La asistencia del Master es el día en curso de todos los trabajadores: franja roja compacta con la fecha (formato «Sábado 5 de sept», en una sola fila) y bajo ella el nombre, la entrada y la salida de cada uno; si el día en curso no tiene fichajes, arranca en el último día con registros. La franja y cualquier registro abren el resumen de fichajes (DaySummaryModal, el mismo que `/staff/history` al pulsar un día); desde el resumen se llega al detalle del trabajador. La navegación entre días se hace por las esquinas inferiores del widget (izquierda = día anterior, derecha = día siguiente, sin pasar de hoy), superpuestas a la lista sin ocupar altura, y no lleva ningún indicador. La tipografía es compacta por excepción (7 px datos, 6 px fecha; ver TOKENS) y las horas van en formato H, con minutos solo cuando son :30, pegadas al guion sin espacios. Si hay hora de entrada pero no de salida, se muestra solo la entrada, sin guion. El widget no se despliega automáticamente al desbordar: si caben en el alto compacto ocupa una celda 1×1 con el nombre «Asistencia» bajo el hueco; si desbordan, muestra un indicador de despliegue muy sutil en la zona inferior y, al pulsarlo, crece a 1×2 (filas 3–4, columna 4) y el nombre desaparece. En escritorio no se despliega: el acceso ocupa su celda 1×1 y su cuerpo cuadrado respeta el tamaño común de los iconos. Sus filas de trabajador son compactas, por debajo del mínimo táctil, por densidad del mosaico (decisión de la propiedad); el conjunto de registros se centra verticalmente en la zona blanca cuando no la llena. La semana de plantilla de `/staff/history` y el resumen semanal del mosaico Staff no cambian. Staff monta Semana, Entrada y Horarios sobre la misma `HomeScreen`. En escritorio Staff usa la plantilla 8×5: resumen semanal 5×2, Horario 5×3 y quince accesos (tres columnas); el slot libre es Perfil, el mismo destino que el Perfil del TabBar (`/profile`), con el mismo recurso visual que Plantilla. En escritorio, el hueco exterior de Ventas, Último cierre, Horario y el resumen semanal Staff ya lo cierra la plantilla 8×5: el contenido interno se reparte en ese hueco (cabecera, información secundaria, contenido principal, complemento) y no se compacta arriba dejando el resto vacío. En Horario, en escritorio las tarjetas de sábado y domingo son deliberadamente más bajas que la zona disponible para las semanas: la semana abierta reserva una altura limitada para título, evento y horas, y el resto se dedica a separar las filas del calendario y ampliar la lectura del mes, días y horas extra. Las semanas cerradas no crecen a costa de las cards de sábado y domingo. En escritorio, la fila de abreviaturas de los días tiene más separación respecto a las fechas de la primera semana, sus centros coinciden con el eje de cada columna de fechas (siete u ocho columnas con EXT), y los indicadores circulares de hoy y de días con actividad se amplían sin alterar su significado. En esas cards, el concepto y los datos disponen del alto disponible: la fuente crece en escritorio y el horario del evento, participantes y categoría distribuyen equitativamente el ancho, sin reducir la escala a la de smartphone. El horario del evento va sin cero inicial: `8h` si los minutos no son 30, `8:30` si lo son. La misma pieza usa la misma composición interna en Admin y en Master.

En la excepción local de Ventas, el widget Ventas conserva su marino original en todos los tamaños; Último cierre, Ventas mensuales y Horarios comparten un azul secundario más sobrio. **Excepción exclusiva de `/master/dashboard` (smartphone y escritorio):** los tres resúmenes de Ventas conservan la composición visual del 5 de noviembre de 2026; en escritorio, Último cierre y Ventas mensuales distribuyen la cabecera y las dos filas de tarjetas en tres franjas de alturas 1:2:1, con el contenido centrado en vertical; Ventas muestra los tramos horarios sin minutos, destaca en verde el texto del tramo en curso, oculta las unidades de ambos rankings y las barras de Productos; los estilos compactos y la retícula móvil experimentales añadidos posteriormente quedan excluidos de Master sin afectar a `/dashboard` ni a los modales de detalle. Último cierre muestra seis indicadores (Ventas, Venta neta, Rendimiento, Efectivo, Tarjeta y Diferencia); Ventas mensuales muestra Ventas, Venta neta, Media, Tickets, T. medio y comparación Mes anterior en escritorio; Ventas vuelve a mostrar gráfica horaria y rankings de horas y productos junto a sus dos KPIs. Esta excepción se activa por props en Master; `/dashboard` mantiene los widgets compactos. Las tarjetas interiores recuperan los tonos semánticos originales de Ventas, Venta neta y tendencia. En los tres widgets de Inicio (Último cierre, Ventas mensuales y Ventas), las tarjetas de Ventas y Venta neta reducen su altura interna respecto al hueco disponible, se centran verticalmente y conservan las cantidades completas sin recortar. En escritorio, las tarjetas de Último cierre y Ventas mensuales son aún más bajas dentro de sus respectivos contenedores, sin reducir la tipografía ni alterar la versión móvil. En ese formato, las etiquetas «Ventas» y «Venta neta» se amplían y se agrupan visualmente junto al importe, sin cambiar el valor ni las medidas de la tarjeta. Las tarjetas de los eventos del widget Horarios siguen el azul secundario. En escritorio, Último cierre y Mensual presentan sus seis indicadores en dos filas de tres columnas, con iguales pistas, tamaños y posiciones; solo sus propias tarjetas pintan fondo, sin color ni sombra fuera de los contornos. Las dos tarjetas principales de Ventas colocan el concepto encima del importe. En el escritorio de `/dashboard`, las tarjetas ocupan el ancho interior del widget, con Ventas encima de Venta neta. La cabecera de Ventas muestra la hora y su acceso en la primera fila, con la fecha y su navegación centradas en la segunda. El reloj y el acceso, el selector de fecha, Ventas y Venta neta ocupan cuatro filas de alturas 1:1:2:2. Las dos tarjetas diarias tienen la misma altura, con relleno vertical adicional, se centran en sus filas y alinean a la izquierda el concepto y el importe. La fila inferior de Ventas mensuales de Admin y las filas de indicadores de Master reservan margen adicional hasta el borde inferior. Ventas mensuales de Admin distribuye el título, el selector y las tarjetas en tres filas de igual altura. Último cierre de Admin centra la cabecera y las tarjetas como dos niveles con separación visible. En escritorio, los widgets de ventas de Admin conservan sus proporciones con espacio suficiente y adaptan las filas al contenido cuando sus contenedores son más bajos. En ventanas de escritorio con menos altura útil, el mosaico Admin reparte el espacio entre dos filas de ventas y tres filas de calendario y accesos para mantenerlos visibles sin desplazamiento. Los accesos toman el tamaño común de la pista más baja y el calendario reduce el alto de su cabecera para dar más separación a sus semanas. Las tarjetas principales de Ventas mensuales y Último cierre en Admin y Master se ajustan a su contenido y se centran dentro de su fila. Último cierre y Ventas mensuales alinean el título arriba a la izquierda, y el selector de mes queda cerca de las tarjetas. Horarios distribuye todas las semanas y eventos visibles en el hueco sin desplazamiento interno; cuando la ventana es baja, reduce el aire entre filas. La página de Ventas y el modal de detalle que abren esos widgets usan la misma familia cromática. En el detalle modal, la tarjeta Productos tiene una sola superficie azul, igual que la tarjeta del resumen, sin fondo adicional en el ranking. Los tres modales de detalle de Ventas abiertos desde Inicio muestran «Pendiente», «Cobros» y «Diferencia» en una sola tarjeta compartida con fondo transparente sobre el color de su bloque, sin dos puntos tras las etiquetas y con los importes completos, nunca truncados ni abreviados. Esta tarjeta distribuye siempre tres parejas «concepto importe» en una única fila horizontal, sin colocar el importe debajo del concepto, incluso en smartphone: solamente en anchuras de móvil se rotulan «Pend», «Cobros» y «Dif», manteniendo enteros los valores. En importes excepcionalmente largos la tarjeta permite desplazamiento horizontal interno, sin ocultar cifras ni añadir filas. En escritorio, los tres modales ocupan todo el alto disponible del dispositivo sin limitarse a 710 px; el desplazamiento sigue siendo interior. La altura adicional NO aumenta el número de filas visibles de productos o tickets: la ventana del ranking de productos tiene un máximo estable de siete filas, y la de tickets de diez, ambas con desplazamiento interior. La altura de cada fila aumenta con el alto de la pantalla, junto con fuentes, importes y miniaturas, sin cargar registros adicionales ni alterar la paginación. La versión smartphone no se modifica. En el detalle abierto desde «Ventas mensuales» el indicador «Media» sustituye a «Rendimiento» y muestra la facturación mensual total dividida entre las fechas distintas con ventas positivas: las fechas con cierre positivo y, en el mes en curso, también el día abierto si ya hay ventas. Los días sin ventas no cuentan; el día abierto no se duplica cuando ya existe un cierre. La página Ventas mantiene su resumen mensual existente. «Pendiente» conserva su acción de filtro. Esa tarjeta conjunta ajusta estrictamente su altura al contenido visible, con márgenes verticales mínimos y sin altura forzada, incluso cuando los importes saltan de línea. En el widget de smartphone, las unidades se atenúan frente a los importes. La retícula exterior, los datos y las acciones conservan sus contratos.

**Identidad**: `data-component="HomeScreen"`. Cada celda: `data-element="slot"` + `data-slot`.

**Estado**: existe. T1 es esta rejilla, no un `max-w-6xl` distinto por rol.

**Código**: `src/components/dashboards/HomeScreen.tsx`.

### Rejilla de catálogo y de accesos (`CatalogGrid` / `AccessMenuGrid`)

**Propósito**: elegir un ítem por icono + nombre, en página (recetas, ingredientes) o en modal (Info, Documentos, Manuales, Caja, Stock).

**Anatomía**: rejilla de celdas cuadradas con imagen y nombre exterior. La celda muestra precio cuando corresponde; en Stock muestra cantidad y unidad en esa misma posición y permite señalar el producto seleccionado. `AccessMenuGrid` mantiene **mínimo 3 columnas**; más solo si el consumidor lo pide. Recetas, Ingredientes y Stock usan cuatro columnas en móvil. Proveedores montan `SupplierPickerGrid` (`DashboardShortcut`, 4 columnas, nombre fuera del squircle).

**Estado**: existe. No es primitiva del sistema.

**Código**: `src/components/catalog/CatalogTile.tsx`.

---

## 4. Reglas del sistema

1. **Antes de crear un componente, se busca.** El producto tiene piezas casi duplicadas porque este paso se ha omitido repetidamente.
2. **Un componente de sistema no conoce el negocio.** Si necesita saber qué es una semana o un albarán, es de dominio.
3. **Los valores vienen de [TOKENS](TOKENS.md).** Un valor literal dentro de un componente es un defecto.
4. **Las variantes son cerradas.** Se eligen de una lista; no se abren pasando estilos desde fuera.
5. **Nada de proliferación de interruptores.** Un componente con cinco parámetros booleanos son treinta y dos estados que nadie ha probado. Se resuelve componiendo o creando una variante explícita.
6. **Toda pieza pulsable cumple el mínimo táctil** y toda zona de acción es indeformable.
7. **Un componente que se usa en una sola pantalla no es del sistema.** Vive junto a su pantalla hasta que aparezca el segundo uso.
8. **Si el inventario no cubre la necesidad, se para.** Inventar una pieza de sistema, una variante nueva o un overlay paralelo exige confirmación explícita. Una composición local de una sola pantalla sigue siendo local (punto 7) y no se declara de sistema.

---

## 5. Estado real del sistema

La jerarquía visual canónica está decidida ([ADR-0010](../4-decisiones/ADR-0010-jerarquia-visual-canonica.md)): tokens → primitivas → plantillas de pantalla → pantallas de negocio. **No se reabren** Modal, Button, PetroleumSegmented, DocumentListRow ni ADR-0007/0008/0009.

Hoy existen: Button, Modal, Surface, Field, SearchField, EmptyState, Notice, KpiStat, PageScreen, DocumentListRow, PetroleumSegmented, DashboardShortcut, HomeScreen. La insignia de estado sigue sin pieza (D27 chips). En Caja/Tesorería, `QuickCashTools` es panel simultáneo (inferior en móvil y Desglose; lateral para la calculadora en escritorio, no capa Modal). `DenominationZoomModal` permanece residual: el contrato no admite un tercer nivel sobre `base → derived`.

Consecuencias observables:
- Las pantallas principales de gestión (Labor, Albaranes, Reservas, Propinas, Carta, Recetas, Ingredientes, Ventas, Tesorería, Asistencia, Perfil, Sala) usan `PageScreen`.
- Sala LIVE usa PageScreen como Ventas: SubNav en toolbar, mesas en pieza de trabajo. Prohibido `rounded-[2.5rem]` e italic de título.
- El resto de pantallas y los literales `#36606F` / `rounded-xl` fuera de esas piezas son [D28](../5-estado/DEUDA.md): deuda de migración, no permiso para clonar cabeceras.
- La navegación inferior sigue implementada dos veces.
- T1 (mosaico Staff/Admin/Master) no es PageScreen: es `HomeScreen` (4×6 en smartphone, 8×5 en escritorio lg+) con `DashboardShortcut` y widgets en huecos.

Este documento es el contrato al que debe converger el código.

---

## 6. Tabla de decisión visual

Una familia = una implementación + el mínimo de variantes justificadas. «No me gusta cómo queda» no es variante.

| Familia | Referencia elegida | Variantes permitidas | Qué hacer con el resto |
|---|---|---|---|
| Button | Contrato vigente | `primary` / `secondary` / `tertiary` / `destructive`; layout `hug`/`fill` | Seguir D27; no quinta variante |
| Modal | Contrato vigente; contenido de detalle = Labor día | `compact` / `standard` / `work` / `day` / `amplify`; capas `base`/`derived`/`system` | No reabrir ADR-0007/8/9 |
| Cabecera/pie Modal | Shell Modal | `headerTone` (compat; no pinta petróleo) | Chrome ≠ Button |
| Surface | PageScreen + Labor card | `page` / `block` | Clones `bg-white rounded-2xl shadow-*` migran; `RecipeCard` huérfano no es referencia |
| Field | Filtro Albaranes (`min-h-12 rounded-xl`) | Una sola densidad de formulario | Steppers de denominación: D27 |
| SearchField | Lupa + input compacto, 32 px / 12 px | Una sola densidad | No es Field. CAT/PROV flotan al lado, sin tarjeta |
| Selector | PetroleumSegmented | `comfortable` / `compact` | Zinc, TimeFilter, CartaLangPicker, celdas de calendario: fuera |
| Tabs | TabBar pabellón (underline) | Anatomía de sección, no radiogroup | No mezclar con PetroleumSegmented |
| Filas | DocumentListRow (solo documentos) | Ninguna genérica | D27: no ListRow universal |
| Tabla operativa (T8) | Propinas + ledger `thead` | Composición: `table` + `tabular-nums`; en PageScreen tabla el `thead` es cabecera de bloque (11 px, 500, versales), no petróleo | No componente Table con 40 props |
| Insignia | PavilionMatchingBadge (anatomía) | Aún local por vocabulario de dominio | No chip factory |
| EmptyState | EXPERIENCIA §7 | `none` / `mismatch` / `error` | Migrar strings «No hay…» en pantallas tocadas |
| Notice | OrphanedSupplierAlert + tokens semánticos | 5 variantes | Toasts (sonner) siguen para feedback de acción |
| PageScreen | DashboardDetailLayout | `list` / `detail` / `form`; `compactHeader`; `fillViewport` | Prohibido `rounded-[2.5rem]` e italic de título |
| Navegación | Navbar + StaffBottomNav | Por rol | Duplicación: deuda previa, no se toca hoy |
| KPI | DashboardVentas + KpiStat | Tonos semánticos | Tira Labor 4 cols: dominio calendario |
| Loading | LoadingSpinner | tamaños | Sin pantalla completa por dato secundario |
| Color / radio / sombra | TOKENS | `elevacion.pagina` para PageScreen | Literales restantes = D28 |

---

## 7. Plantillas de pantalla (T1–T8)

No son ocho componentes gigantes. Son composiciones. Lo decide [ADR-0010](../4-decisiones/ADR-0010-jerarquia-visual-canonica.md). El término es **plantilla de pantalla**, no «plantilla» (equipo).

| Id | Nombre | Materialización | Anatomía |
|---|---|---|---|
| T1 | Dashboard mosaico | HomeScreen + DashboardShortcut + widgets en huecos. **No** PageScreen | 4×6 smartphone; 8×5 escritorio (lg+); pista = squircle; widget 2×2 / 4×2 / 4×4 / 4×1 / 2×1 / 3×2 |
| T2 | Listado | `PageScreen` `template="list"` | cabecera, filtros (`rightSlot` o cuerpo), lista/tabla, empty, acciones |
| T3 | Detalle | `PageScreen` `template="detail"` | cabecera, información, secciones, acciones |
| T4 | Formulario | `PageScreen` `template="form"` + Field + footer Button | cabecera, campos, grupos, validación, pie |
| T5 | Modal | `Modal` contrato; densidad de cuerpo = Labor día | header / body / footer / `espacio.3` Header→Body |
| T6 | Modal derivado | `Modal` `layer="derived"` + ADR-0009 | subordinación, header, body, footer, `parentInstance` |
| T7 | Selector | PetroleumSegmented | opciones, selected, disabled vía CSS, feedback de foco |
| T8 | Tabla operativa | Composición (no componente) | filas uniformes, `tabular-nums` a la derecha, sin scroll X en Modal; en PageScreen tabla el `thead` es cabecera de bloque, no petróleo |

Una pantalla nueva de gestión usa T2/T3/T4. Una pantalla nueva de mosaico usa T1. Un overlay usa T5/T6. Si la anatomía no cabe, se pregunta; no se clona una cabecera de marca.
