export type Lang = 'en' | 'es';

const en = {
  meta: {
    title: 'Velox Downloader — full-speed downloads, under your control',
    description: 'Open-source desktop download manager built with Rust, Tauri 2, React and TypeScript. Captures browser downloads, splits them into parallel chunks, and resumes after restarts.',
    locale: 'en_US',
  },
  nav: {
    aria: 'Main',
    links: [
      { href: '#how', label: 'How it works' },
      { href: '#features', label: 'Features' },
      { href: '#browsers', label: 'Browsers' },
      { href: '#download', label: 'Download' },
    ],
    language: 'Language',
  },
  footer: {
    github: 'GitHub',
    releases: 'Releases',
    issues: 'Issues',
  },
  hero: {
    eyebrow: 'open source · Windows & Linux',
    titleA: 'Your browser starts it.',
    titleB: 'Velox finishes it fast.',
    descA: 'An open-source download manager built with ',
    descB: ' and ',
    descC: '. It captures downloads from your browser, splits them into parallel chunks, and resumes exactly where it left off — even after a reboot.',
    windows: 'Download for Windows',
    linux: 'Linux (x64)',
    viewSource: 'View source',
    chips: ['Rust engine', 'Tauri 2', 'React + TS', 'AGPL-3.0'],
    liveFlow: 'live data flow',
    capturing: 'capturing',
    statChunks: 'chunks',
    statRange: 'range',
    statResume: 'resume',
    statUpdates: 'updates',
  },
  how: {
    eyebrow: 'how it works',
    title: 'From click to disk, without the wait',
    steps: {
      capture: {
        title: 'Capture',
        body: 'The browser extension hands the download to Velox over native messaging — with cookies and referrer intact, so authenticated and CDN links keep working.',
      },
      probe: {
        title: 'Probe & route',
        body: 'Velox probes the URL, detects anti-bot pages, checks Range support and resolves file-hosting landing pages into direct links before a single byte is wasted.',
      },
      download: {
        title: 'Download & resume',
        body: 'Up to 8 chunks download in parallel with per-host strategies and token-bucket speed limits. Checkpoints persist progress, so a restart never costs you the download.',
      },
    },
  },
  features: {
    eyebrow: 'features',
    title: 'Built to move data',
    subtitle: 'Every detail tuned for throughput — from the first range request to the last byte on disk.',
    cards: {
      chunks: {
        title: 'Parallel chunked downloads',
        body: 'One connection leaves bandwidth on the table. Velox saturates the link with concurrent Range requests.',
      },
      speed: {
        title: 'Speed limiting',
        body: 'Keep the network usable while big files fly. Drag the throttle to feel it.',
      },
      resume: {
        title: 'Checkpoint resume',
        body: 'Survive restarts and reboots — Velox picks up from the last saved checkpoint.',
      },
      recovery: {
        title: 'CDN link recovery',
        body: 'Expired share links get resolved back to a working direct download.',
      },
      queues: {
        title: 'Smart queues',
        body: 'Named queues with intelligent concurrency keep batches orderly.',
      },
      paths: {
        title: 'Path variables',
        body: 'Route files into folders automatically using the date, domain or content type.',
      },
      hosts: {
        title: 'Per-host strategies',
        body: 'Timeouts, chunk counts and User-Agent adapt to each host automatically.',
      },
    },
  },
  browsers: {
    eyebrow: 'browsers',
    title: 'Works with your browser',
    body: 'Chrome, Chromium, Edge, Brave and Firefox extensions capture downloads through a persistent native-messaging channel — with auto-reconnect and cookie capture for auth walls.',
    note: 'For reliable capture, turn off your browser’s “ask where to save each file” dialog. Firefox users should disable “Always ask you where to save files”.',
    setup: 'Setup instructions →',
    hostsAria: 'Supported file hosts',
  },
  openSource: {
    eyebrow: 'open source',
    title: 'Open source. No account. No ads.',
    body: 'Velox is AGPL-3.0 licensed and developed in the open. Updates are signed with minisign and verified before they ever touch your install.',
    star: 'Star on GitHub',
    windowTitle: 'velox — stack',
    stack: {
      engine: 'engine',
      shell: 'shell',
      ui: 'ui',
      license: 'license',
      platforms: 'platforms',
    },
  },
  download: {
    eyebrow: 'get started',
    title: 'Take back your downloads',
    body: 'Free, open source, and ready in under a minute. Grab the installer for your platform and add the browser extension.',
    windows: 'Download for Windows',
    linux: 'Linux installer',
    chrome: 'Chrome extension',
    firefox: 'Firefox extension',
    all: 'All releases',
  },
  pipeline: {
    aria: 'Animated data flow from browser through the Velox engine into parallel chunks and disk',
    browser: 'Browser',
    extension: 'extension',
    engine: 'Velox',
    engineSub: 'Rust engine',
    disk: 'Disk',
    resume: 'resume',
  },
  speedometer: {
    live: 'live throughput',
  },
  demos: {
    status: {
      connecting: 'connecting',
      downloading: 'downloading',
      completed: 'completed',
      checkpoint: 'checkpoint saved',
      restarted: 'app restarted',
      resuming: 'resuming',
      expired: 'link expired',
      resolving: 'resolving',
      resolved: 'link resolved',
      retrying: 'retrying',
    },
    chunk: {
      range: 'range requests',
      parallel: 'velox · 8 parallel chunks',
      browser: 'browser · 1 stream',
      single: 'single stream',
    },
    speed: {
      limit: 'speed limit',
      live: 'live throughput',
      token: 'token bucket · 8 chunks',
      applies: 'applies live',
      ariaRange: 'Speed limit in megabytes per second',
      ariaSet: (v: number) => `Set limit to ${v} MB/s`,
      modes: { gentle: 'gentle', balanced: 'balanced', fullThrottle: 'full throttle' },
    },
    resume: {
      progress: 'progress',
      resumesAt: 'resumes at 62%',
      savedAt: '8 chunks · saved at 62%',
      left: '2.1 GB left',
    },
    recovery: {
      title: 'link recovery',
      expired: '403 · link expired',
      resolved: '200 OK · direct link resolved',
    },
    queues: {
      workers: 'workers',
      busy: (b: number, total: number) => `${b}/${total} busy`,
      files: (n: number) => `${n} ${n === 1 ? 'file' : 'files'}`,
      active: (n: number) => `${n} active`,
      queued: 'queued',
      names: ['isos', 'datasets', 'movies'],
    },
    paths: {
      savePath: 'save path',
      template: 'template → resolved',
      recentlyRouted: 'recently routed',
      auto: 'auto',
    },
    hosts: {
      perHost: 'per host',
      autoTuned: 'auto-tuned',
      chunks: (n: number) => `${n} chunks`,
      chips: {
        cdn: ['Chrome UA', '30s timeout'],
        slow: ['retry ×3', '90s timeout'],
      },
    },
  },
};

export type Copy = typeof en;

const es: Copy = {
  meta: {
    title: 'Velox Downloader — descargas a toda velocidad, bajo tu control',
    description: 'Gestor de descargas de escritorio y código abierto hecho con Rust, Tauri 2, React y TypeScript. Captura las descargas de tu navegador, las divide en fragmentos paralelos y las reanuda tras reiniciar.',
    locale: 'es_ES',
  },
  nav: {
    aria: 'Principal',
    links: [
      { href: '#how', label: 'Cómo funciona' },
      { href: '#features', label: 'Funciones' },
      { href: '#browsers', label: 'Navegadores' },
      { href: '#download', label: 'Descargar' },
    ],
    language: 'Idioma',
  },
  footer: {
    github: 'GitHub',
    releases: 'Versiones',
    issues: 'Incidencias',
  },
  hero: {
    eyebrow: 'código abierto · Windows y Linux',
    titleA: 'Tu navegador la inicia.',
    titleB: 'Velox la termina rápido.',
    descA: 'Un gestor de descargas de código abierto hecho con ',
    descB: ' y ',
    descC: '. Captura las descargas de tu navegador, las divide en fragmentos paralelos y las reanuda justo donde se quedaron, incluso tras reiniciar el equipo.',
    windows: 'Descargar para Windows',
    linux: 'Linux (x64)',
    viewSource: 'Ver código',
    chips: ['Motor en Rust', 'Tauri 2', 'React + TS', 'AGPL-3.0'],
    liveFlow: 'flujo de datos en vivo',
    capturing: 'capturando',
    statChunks: 'fragmentos',
    statRange: 'range',
    statResume: 'reanudar',
    statUpdates: 'actualizaciones',
  },
  how: {
    eyebrow: 'cómo funciona',
    title: 'Del clic al disco, sin esperas',
    steps: {
      capture: {
        title: 'Captura',
        body: 'La extensión del navegador entrega la descarga a Velox mediante native messaging, con las cookies y el referrer intactos, para que los enlaces autenticados y de CDN sigan funcionando.',
      },
      probe: {
        title: 'Sondeo y ruta',
        body: 'Velox analiza la URL, detecta páginas anti-bot, comprueba la compatibilidad con Range y convierte las páginas de alojamiento de archivos en enlaces directos antes de desperdiciar un solo byte.',
      },
      download: {
        title: 'Descarga y reanudación',
        body: 'Hasta 8 fragmentos se descargan en paralelo con estrategias por host y límites de velocidad token-bucket. Los checkpoints guardan el progreso, así que reiniciar nunca te cuesta la descarga.',
      },
    },
  },
  features: {
    eyebrow: 'funciones',
    title: 'Hecho para mover datos',
    subtitle: 'Cada detalle está afinado para el rendimiento: desde la primera petición Range hasta el último byte en disco.',
    cards: {
      chunks: {
        title: 'Descargas en fragmentos en paralelo',
        body: 'Una sola conexión desaprovecha ancho de banda. Velox satura el enlace con peticiones Range concurrentes.',
      },
      speed: {
        title: 'Límite de velocidad',
        body: 'Mantén la red usable mientras vuelan los archivos grandes. Arrastra el control para probarlo.',
      },
      resume: {
        title: 'Reanudación con checkpoint',
        body: 'Sobrevive a reinicios y apagados: Velox retoma desde el último checkpoint guardado.',
      },
      recovery: {
        title: 'Recuperación de enlaces CDN',
        body: 'Los enlaces caducados se resuelven de nuevo en una descarga directa funcional.',
      },
      queues: {
        title: 'Colas inteligentes',
        body: 'Colas con nombre y concurrencia inteligente mantienen los lotes en orden.',
      },
      paths: {
        title: 'Variables de ruta',
        body: 'Organiza los archivos en carpetas automáticamente según la fecha, el dominio o el tipo de contenido.',
      },
      hosts: {
        title: 'Estrategias por host',
        body: 'Los timeouts, el número de fragmentos y el User-Agent se adaptan automáticamente a cada host.',
      },
    },
  },
  browsers: {
    eyebrow: 'navegadores',
    title: 'Funciona con tu navegador',
    body: 'Las extensiones para Chrome, Chromium, Edge, Brave y Firefox capturan las descargas a través de un canal persistente de native messaging, con reconexión automática y captura de cookies para muros de autenticación.',
    note: 'Para una captura fiable, desactiva el diálogo «preguntar dónde guardar cada archivo» del navegador. En Firefox, desactiva «Preguntar siempre dónde guardar los archivos».',
    setup: 'Instrucciones de instalación →',
    hostsAria: 'Alojamientos de archivos compatibles',
  },
  openSource: {
    eyebrow: 'código abierto',
    title: 'Código abierto. Sin cuenta. Sin anuncios.',
    body: 'Velox tiene licencia AGPL-3.0 y se desarrolla en abierto. Las actualizaciones se firman con minisign y se verifican antes de tocar tu instalación.',
    star: 'Dale una estrella en GitHub',
    windowTitle: 'velox — stack',
    stack: {
      engine: 'motor',
      shell: 'shell',
      ui: 'interfaz',
      license: 'licencia',
      platforms: 'plataformas',
    },
  },
  download: {
    eyebrow: 'empieza ahora',
    title: 'Recupera tus descargas',
    body: 'Gratis, de código abierto y listo en menos de un minuto. Descarga el instalador para tu plataforma y añade la extensión del navegador.',
    windows: 'Descargar para Windows',
    linux: 'Instalador para Linux',
    chrome: 'Extensión para Chrome',
    firefox: 'Extensión para Firefox',
    all: 'Todas las versiones',
  },
  pipeline: {
    aria: 'Flujo de datos animado desde el navegador a través del motor Velox hasta fragmentos en paralelo y el disco',
    browser: 'Navegador',
    extension: 'extensión',
    engine: 'Velox',
    engineSub: 'motor Rust',
    disk: 'Disco',
    resume: 'reanudar',
  },
  speedometer: {
    live: 'velocidad en vivo',
  },
  demos: {
    status: {
      connecting: 'conectando',
      downloading: 'descargando',
      completed: 'completada',
      checkpoint: 'checkpoint guardado',
      restarted: 'app reiniciada',
      resuming: 'reanudando',
      expired: 'enlace caducado',
      resolving: 'resolviendo',
      resolved: 'enlace resuelto',
      retrying: 'reintentando',
    },
    chunk: {
      range: 'peticiones Range',
      parallel: 'velox · 8 fragmentos en paralelo',
      browser: 'navegador · 1 flujo',
      single: 'un solo flujo',
    },
    speed: {
      limit: 'límite de velocidad',
      live: 'velocidad en vivo',
      token: 'token bucket · 8 fragmentos',
      applies: 'se aplica en vivo',
      ariaRange: 'Límite de velocidad en megabytes por segundo',
      ariaSet: (v: number) => `Fijar límite en ${v} MB/s`,
      modes: { gentle: 'suave', balanced: 'equilibrado', fullThrottle: 'sin límite' },
    },
    resume: {
      progress: 'progreso',
      resumesAt: 'reanuda al 62%',
      savedAt: '8 fragmentos · guardado al 62%',
      left: 'quedan 2.1 GB',
    },
    recovery: {
      title: 'recuperación de enlace',
      expired: '403 · enlace caducado',
      resolved: '200 OK · enlace directo resuelto',
    },
    queues: {
      workers: 'trabajadores',
      busy: (b: number, total: number) => `${b}/${total} ocupados`,
      files: (n: number) => `${n} ${n === 1 ? 'archivo' : 'archivos'}`,
      active: (n: number) => `${n} activos`,
      queued: 'en cola',
      names: ['isos', 'datasets', 'películas'],
    },
    paths: {
      savePath: 'ruta de guardado',
      template: 'plantilla → resultado',
      recentlyRouted: 'enrutados recientemente',
      auto: 'auto',
    },
    hosts: {
      perHost: 'por host',
      autoTuned: 'autoajustado',
      chunks: (n: number) => `${n} fragmentos`,
      chips: {
        cdn: ['UA de Chrome', 'timeout 30s'],
        slow: ['reintento ×3', 'timeout 90s'],
      },
    },
  },
};

export const copy: Record<Lang, Copy> = { en, es };
