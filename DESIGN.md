---
name: Velox Downloader
description: Gestor de descargas multiplataforma open-source — velocidad y control en una interfaz premium
colors:
  primary: "#00E5FF"
  primary-hover: "#33ECFF"
  primary-dark: "#00A3B5"
  primary-ink: "#000000"
  accent: "#7C3AED"
  accent-hover: "#9333EA"
  destructive: "#FF334B"
  destructive-hover: "#FF5575"
  surface-bg: "#030304"
  surface-card: "#08090C"
  surface-secondary: "#0D0E12"
  surface-muted: "#12141C"
  surface-elevated: "#0F1116"
  ink-primary: "#F4F5F6"
  ink-secondary: "#E2E8F0"
  ink-muted: "#8A94A6"
  ink-brand: "#A0AEC0"
  border-default: "rgba(255, 255, 255, 0.04)"
  border-visible: "rgba(255, 255, 255, 0.05)"
  border-active: "rgba(0, 229, 255, 0.25)"
  icon-cyan: "#00E5FF"
  icon-blue: "#2962FF"
  icon-purple: "#7C3AED"
  green-active: "#00FF88"
typography:
  headline:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "normal"
  body:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
  label:
    fontFamily: "Outfit, -apple-system, BlinkMacSystemFont, Segoe UI, Roboto, sans-serif"
    fontSize: "10px"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "0.05em"
    textTransform: "uppercase"
  mono:
    fontFamily: "JetBrains Mono, Courier New, Courier, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "normal"
rounded:
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
  "2xl": "24px"
  full: "9999px"
spacing:
  "1": "4px"
  "2": "8px"
  "3": "12px"
  "4": "16px"
  "5": "20px"
  "6": "24px"
  "8": "32px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.full}"
    padding: "12px 20px"
    height: "36px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
    boxShadow: "0 0 25px rgba(0, 229, 255, 0.25)"
    scale: "1.03"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-brand}"
    rounded: "{rounded.lg}"
    padding: "6px"
    height: "32px"
  button-ghost-hover:
    backgroundColor: "rgba(255, 255, 255, 0.05)"
    textColor: "#FFFFFF"
  input-default:
    backgroundColor: "{colors.surface-bg}"
    textColor: "#FFFFFF"
    rounded: "{rounded.lg}"
    padding: "8px 12px"
    height: "40px"
    borderColor: "{colors.border-visible}"
  input-focus:
    borderColor: "{colors.primary}"
    boxShadow: "0 0 0 2px rgba(0, 229, 255, 0.2)"
  dialog-content:
    backgroundColor: "{colors.surface-card}"
    rounded: "{rounded['2xl']}"
    padding: "24px"
    borderColor: "{colors.border-visible}"
  filter-button-active:
    backgroundColor: "rgba(0, 229, 255, 0.12)"
    textColor: "#FFFFFF"
    rounded: "{rounded.lg}"
    padding: "10px 12px"
    borderColor: "rgba(0, 229, 255, 0.25)"
  download-card:
    backgroundColor: "rgba(8, 9, 12, 0.85)"
    rounded: "{rounded.lg}"
    padding: "0"
    borderColor: "{colors.border-default}"
---

# Design System: Velox Downloader

## 1. Overview

**Creative North Star: "El Estudio Premium"**

Velox es un estudio premium sobre fondo oscuro. Cada elemento está donde tiene que estar: preciso, iluminado, profesional. No hay ruido decorativo ni adornos que distraigan de la tarea. Las herramientas de descarga se presentan con la claridad de un panel de control suizo: información jerárquica, controles táctiles con feedback inmediato, y una atmósfera técnica pero refinada.

El diseño rechaza explícitamente la estética sobrecargada de IDM y JDownloader. Donde esas apps usan paneles densos, iconos genéricos y borders excesivos, Velox usa espacios abiertos, glows sutiles como acentos y una tipografía limpia que comunica confianza. La oscuridad del fondo no es "modo oscuro por defecto" sino *atelier lighting*: el contenido se ilumina, el fondo desaparece.

**Key Characteristics:**

- **Estudio premium.** Herramientas profesionales sobre fondo oscuro. Cada tool en su lugar, sin ruido.
- **Táctil y preciso.** Cada interacción responde: hover eleva 2px, active escala 0.98, glows aparecen al contacto. La UI se siente física.
- **Luz como jerarquía.** Los glows no son decorativos — marcan interactividad, estado activo y progreso. Sin glow = pasivo. Con glow = vivo.
- **Información clara, no ruido.** Datos de descarga visibles de un vistazo. La densidad aumenta solo cuando el usuario la necesita (detalle de chunks, speed por conexión).

## 2. Colors

Una paleta de tres acentos sobre base oscura: cian como voz principal, azul como soporte técnico, púrpura para acentos secundarios. El fondo es negro estudio (#030304), no grase oscuro.

### Primary
- **Cyan Eléctrico** (#00E5FF): Voz principal de la interfaz. Botones primarios, links activos, focus rings, indicadores de progreso, glows activos. Es el color que "habla" en la UI.
- **Cyan Claro** (#33ECFF): Hover state del primary. Brilla ligeramente más.
- **Primary Ink** (#000000): Texto sobre fondo cyan. Garantiza contraste máximo en botones CTA.

### Accent
- **Púrpura Estudio** (#7C3AED): Acento secundario para badges de colas, indicadores de features experimentales, iconos de alerta informativa. Nunca compite con el cyan primario.

### Destructive
- **Rojo Señal** (#FF334B): Acciones destructivas, eliminación, errores. Usado con moderación — su saturación lo hace notable incluso en fondo oscuro.

### Neutral
- **Fondo Estudio** (#030304): La superficie base. Negro puro con un toque mínimo de frío. No es carbón ni gris — es negro estudio.
- **Card Surface** (#08090C): Superficie de cards, diálogos, paneles. Un escalón sobre el fondo.
- **Secondary Surface** (#0D0E12): Sidebars, toolbars, paneles secundarios. Distinción sutil de card.
- **Muted Surface** (#12141C): Hover states sobre secondary, scrollbar tracks, superficies muertas.
- **Elevated Surface** (#0F1116): Logo container, elementos que necesitan destacar sobre secondary.
- **Ink Primary** (#F4F5F6): Texto principal. Blanco ligeramente atenuado para reducir fatiga visual.
- **Ink Secondary** (#E2E8F0): Texto secundario, metadatos.
- **Ink Muted** (#8A94A6): Labels, placeholders, texto deshabilitado, iconos pasivos.
- **Ink Brand** (#A0AEC0): Texto de marca, etiquetas de branding en toolbar.
- **Border Default** (rgba(255,255,255,0.04)): Borde apenas perceptible. Separa sin imponerse.
- **Border Visible** (rgba(255,255,255,0.05)): Borde estructural en cards, inputs, modales.

### Named Rules
**The Cyan Command Rule.** El cyan primario (#00E5FF) se reserva exclusivamente para elementos interactivos y de estado: botones primarios, focus rings, indicadores de progreso activo, glows de hover en elementos seleccionables, badges de estado "vivo". Nunca se usa como fondo decorativo, relleno pasivo o adorno. Su presencia siempre significa "podés interactuar con esto" o "esto está activo". En una pantalla con 10 descargas, máximo 2-3 elementos compiten por la atención del cyan.

## 3. Typography

**Font Principal:** Outfit (con -apple-system, BlinkMacSystemFont, Segoe UI, Roboto como fallback)
**Font Mono:** JetBrains Mono (con Courier New, Courier, monospace como fallback)

**Carácter:** Una familia sans-serif limpia y versátil para toda la interfaz, complementada por una mono precisión para datos técnicos. Outfit aporta calibración profesional — ni demasiado geométrica (perdería calidez) ni demasiado humanista (perdería precisión técnica). JetBrains Mono refuerza la sensación de herramienta de precisión donde los números importan.

### Hierarchy
- **Headline** (Bold 700, 15px, 1.2 leading, -0.02em tracking): Títulos de diálogos, encabezados de paneles. Solo 1-2 por vista.
- **Title** (Semibold 600, 13px, 1.3 leading): Nombres de archivo, nombres de cola, títulos de sección.
- **Body** (Regular 400, 12px, 1.4 leading): Texto general, descripciones, detalles de descarga, metadatos. Densidad cómoda para tablas de datos.
- **Label** (Bold 700, 10px, 1.2 leading, +0.05em tracking, uppercase): Etiquetas de sección, tabs, headers de tabla, badges. La jerarquía la da el tracking y el uppercase, no el tamaño.
- **Mono** (Regular 400, 12px, 1.4 leading): Velocidades, tamaños, fechas, dominios, IDs, cualquier dato que el usuario pueda querer copiar o comparar. Consistencia mono = datos precisos.

### Named Rules
**The One Family Rule.** Outfit lo lleva todo — headlines, body, labels, buttons. Sin pairing, sin display font, sin contraste tipográfico. JetBrains Mono es la única excepción, y solo para datos. Usar una segunda sans-serif es un error de diseño.

**The Mono-For-Data Rule.** Si un valor es numérico, una fecha, o un identificador que el usuario podría copiar o comparar entre dos filas, va en JetBrains Mono. Si es texto narrativo (nombre de archivo, descripción), va en Outfit. No hay zona gris: o es dato o es texto.

## 4. Elevation

El sistema usa **capas luminosas** en vez de sombras tradicionales. La elevación se comunica mediante bordes brillantes y glows, no mediante blur oscuro. Una superficie elevada tiene un borde más visible y un glow sutil que la separa del fondo. Las sombras reales (drop-shadow) existen pero son secundarias — su rol es dar peso a modales y diálogos flotantes, no a la jerarquía de superficie.

**Premium Lifted.** Los paneles y cards descansan sobre el fondo estudio con un borde de 1px rgba(255,255,255,0.04–0.05). Al hacer hover, el borde se ilumina (rgba(0,229,255,0.2)) y la superficie se traduce 2px hacia arriba. Es textura, no sombra.

### Shadow Vocabulary
- **Card resting** (`box-shadow: 0 0 0 1px rgba(255,255,255,0.04), 0 4px 20px rgba(0,0,0,0.5)`): Cards en reposo, filas de tabla, elementos de sidebar.
- **Card hover** (`box-shadow: 0 8px 30px rgba(0,0,0,0.6), 0 0 20px rgba(0,229,255,0.04)`): Cards al hacer hover — la elevación se siente como un paso hacia el usuario.
- **Modal backdrop** (`box-shadow: 0 25px 50px rgba(0,0,0,0.5)`): Diálogos y modales. Sombra marcada pero limpia.
- **Glow primary** (`box-shadow: 0 0 25px rgba(0,229,255,0.25)`): Botón primario en hover. El glow indica "esto es lo que querés apretar".
- **Glow accent** (`box-shadow: 0 0 25px rgba(124,58,237,0.25)`): Elementos accent en hover.
- **Inner glow** (`box-shadow: inset 0 0 10px rgba(0,229,255,0.1)`): Efecto de foco interno, usado en estados selected o active de inputs.

### Named Rules
**The Premium Lift Rule.** Todo elemento interactivo responde al hover con translateY(-2px) y border glow. Sin excepciones. Plano en reposo; vivo en interacción. Esta elevación no es decorativa — es la UI diciendo "esto es clickeable".

**The No-Drop-Shadow-Default Rule.** Las sombras (box-shadow con blur oscuro) solo aparecen en modales y menus flotantes. Las cards y paneles usan glows y bordes, no sombras. Si tiene drop-shadow, está flotando sobre todo lo demás.

## 5. Components

### Buttons
- **Shape:** Pill en modo SaaS (border-radius: 9999px), rounded-lg (12px) en modo default.
- **Primary:** Fondo cyan (#00E5FF), texto negro, padding 12px 20px. En hover: escala 1.03 con glow cyan.
- **Hover / Focus:** Escala 1.03 (pill) o active:scale-[0.98] (default). Focus visible con ring cyan de 2px. Transición all 200ms ease.
- **Ghost/Icon:** Sin fondo, texto ink-brand (#A0AEC0). Hover: fondo rgba(255,255,255,0.05), texto blanco. Active: scale 0.95.
- **Destructive:** Fondo rojo señal (#FF334B), texto blanco. Mismo glow rojo en hover.
- **Saas-pill:** Borde sutil rgba(255,255,255,0.04), fondo translúcido. Hover: borde se ilumina, escala suave 1.03.
- **Saas-primary:** Gradiente de primary a primary-light, full rounded. Hover con glow cyan.

### Inputs / Fields
- **Style:** Fondo estudio (#030304), borde 1px rgba(255,255,255,0.05), rounded-lg (12px), altura 40px.
- **Focus:** Ring cyan 2px con offset 2px, borde cyan (#00E5FF).
- **Hover:** Borde se aclara ligeramente (rgba(0,229,255,0.3)).
- **Placeholder:** Texto muted (#8A94A6). Mismo contraste 4.5:1 que body text.
- **Disabled:** Opacidad 50%, cursor not-allowed.

### Dialogs / Modals
- **Structure:** Overlay negro 80% con backdrop-blur-sm. Content card sobre fondo card (#08090C), borde visible, rounded-2xl (24px).
- **Animation:** Dialog-enter con scale 0.95 + translateY(8px) → scale 1 + translateY(0), 250ms cubic-bezier(0.16, 1, 0.3, 1).
- **Close button:** rounded-xl, icono muted (#8A94A6), hover blanco con fondo white/[0.05].
- **Width:** max-w-lg (600px) para settings, 500px para queues.

### Cards / Download Rows
- **Style:** Gradiente sutil de card a bg ligeramente más oscuro, borde rgba(255,255,255,0.04), rounded-lg.
- **Hover:** translateY(-2px), borde se ilumina rgba(0,229,255,0.2), glow ambiental.
- **Internal padding:** 12px 16px (varía por contenido).
- **Progress bar:** Gradiente animado cyan → blue → purple con shimmer 3s linear infinite (en estado activo).

### Sidebar Filter Buttons
- **Inactive:** Fondo zinc-950/50 (equivalente a #0A0B0E), borde apenas visible, texto slate-200.
- **Active:** Fondo cyan al 12% de opacidad, borde cyan al 25%, glow sutil. Texto blanco.
- **Hover (inactive):** Fondo blanco al 8%, borde visible. TranslateX(+4px) como micro-animación.
- **Shape:** Rounded-lg (12px), padding 10px 12px, altura auto.

### Toolbar
- **Background:** #050608/85 con backdrop-blur-xl. Borde inferior sutil.
- **Logo container:** Elevated surface (#0F1116), borde rgba(255,255,255,0.06), rounded-lg, glow cyan sm.
- **Center control group:** Fondo #0C0D12, borde visible, rounded-full, padding 8px 16px.
- **Window controls:** Rounded-md, hover sutil. Close button hover con rojo señal.

### Named Rules
**The Tactile Response Rule.** Todo elemento clickeable tiene active:scale-[0.98] — desde botones hasta icon toolbar buttons. Esta compresión de 2% en press hace que la UI se sienta físicamente responsiva. Excepción: botones pill usan active:scale-[0.97] y hover:scale-[1.03] para una sensación más elástica.

## 6. Do's and Don'ts

### Do:
- **Do** usar cyan primario solo para elementos interactivos y de estado activo. Su rareza es lo que le da peso.
- **Do** mantener al menos 4.5:1 de contraste en todo texto body contra su fondo. Los grises muteds (#8A94A6) deben ir sobre fondo oscuro, no sobre card surface.
- **Do** aplicar translateY(-2px) en hover de toda superficie interactiva (cards, filas, paneles).
- **Do** usar JetBrains Mono para todo valor numérico que el usuario pueda comparar entre filas.
- **Do** escalar botones primarios a 1.03 en hover y 0.97 en active para feedback táctil.
- **Do** mantener el fondo estudio (#030304) como superficie base — no usar grises carbón como alternativa.
- **Do** usar el gradiente animado cyan→blue→purple para progress bars activos. Es el único motion decorativo permitido porque comunica "downloading" sin palabras.

### Don't:
- **Don't** imitar IDM o JDownloader. Nada de paneles densos, iconos genéricos, borders decorativos gruesos, ni estética de software de escritorio de los 2000s.
- **Don't** usar cyan como fondo decorativo o relleno pasivo. Si no es interactivo o de estado, no lleva cyan.
- **Don't** mezclar una segunda sans-serif con Outfit. Una familia para toda la UI, una mono para datos.
- **Don't** usar drop-shadow en cards o paneles. Los glows y bordes son el sistema de elevación. Las sombras son solo para modales y menús flotantes.
- **Don't** poner display fonts en labels, botones o data UI. Outfit regular a bold cubre todo.
- **Don't** animar layout properties (width, height, top, left). Solo transform y opacity para rendimiento.
- **Don't** usar side-stripe borders (border-left/right > 1px de color) como acento en cards o filas. Preferir background tint, full border glow, o icono.
- **Don't** usar gradient text (background-clip: text con gradiente). Los títulos van en Outfit bold sólido.
- **Don't** implementar glassmorphism decorativo. Backdrop-filter solo en toolbar y modal overlay por razones funcionales.
- **Don't** usar numbered section markers (01/02/03) como scaffolding visual.
- **Don't** poner texto que desborde su contenedor en tablet/mobile. Probar headings largos en cada breakpoint.
