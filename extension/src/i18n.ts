// Lightweight i18n for the Velox browser extension (Chrome/Firefox).
// Language preference is stored in browser.storage.local under 'velox_language'.

export type Lang = 'en' | 'es';

export const DEFAULT_LANG: Lang = 'en';

const messages: Record<Lang, Record<string, string>> = {
  en: {
    // Common
    'common.back': 'Back',
    'common.add': 'Add',
    'common.delete': 'Delete',
    'common.download': 'Download',
    'common.today': 'Today',
    'common.total': 'Total',
    'common.domains': 'Domains',

    // Popup
    'popup.connecting': 'Connecting to Velox…',
    'popup.mediaDetected': 'Media detected',
    'popup.mediaFoundOne': '1 item found',
    'popup.mediaFoundMany': '{{count}} items found',
    'popup.scanAgain': 'Scan again',
    'popup.noMedia': 'No media detected',
    'popup.noMediaHint': 'Browse a page with video/audio',
    'popup.blockedSites': 'Blocked sites',
    'popup.blockedSitesDesc': 'Velox will ignore downloads from these domains',
    'popup.domainPlaceholder': 'domain.com',
    'popup.noBlockedDomains': 'No blocked domains',
    'popup.globalCapture': 'Global Capture',
    'popup.globalCaptureActive': 'Intercepting browser downloads',
    'popup.globalCaptureInactive': 'Capture disabled globally',
    'popup.pauseActive': 'Pause active',
    'popup.captureInProgress': 'Capture in progress',
    'popup.pauseActiveDesc': 'Downloads will not be captured',
    'popup.pauseInactiveDesc': 'Downloads will be intercepted',
    'popup.currentSite': 'Current site',
    'popup.blockedBadge': 'BLOCKED',
    'popup.reactivateSite': 'Reactivate capture on this site',
    'popup.disableSite': 'Disable on this site',
    'popup.mediaTab': 'Media ({{count}})',
    'popup.blockedTab': 'Blocked ({{count}})',
    'popup.statusInactive': 'INACTIVE',
    'popup.statusPaused': 'PAUSED',
    'popup.statusActive': 'ACTIVE',
    'popup.fallbackName': 'media',
    'popup.language': 'Change language',
    'popup.settings': 'Open settings',

    // Options
    'options.loading': 'Loading configuration…',
    'options.nav.general': 'General',
    'options.nav.blocked': 'Blocked',
    'options.nav.allowed': 'Allowed',
    'options.nav.paused': 'Paused',
    'options.nav.stats': 'Statistics',
    'options.general.title': 'General Settings',
    'options.general.subtitle': 'Control how Velox Downloader works',
    'options.general.captureEnabled': 'Capture enabled',
    'options.general.captureEnabledDesc': 'Enable or disable download capture',
    'options.general.globalPause': 'Global pause',
    'options.general.globalPauseDesc': 'Temporarily stops all captures',
    'options.general.captureAll': 'Capture all',
    'options.general.captureAllDesc': 'Ignore the allowed list and capture everything',
    'options.general.importExport': 'Import / Export',
    'options.general.exportConfig': 'Export configuration',
    'options.general.importConfig': 'Import configuration',
    'options.general.language': 'Language',
    'options.general.languageDesc': 'Language of the extension interface',
    'options.blocked.title': 'Blocked Domains',
    'options.blocked.subtitle': 'Downloads from these domains will never be captured',
    'options.blocked.placeholder': 'Add domain (e.g. malicious.com)',
    'options.blocked.empty': 'No blocked domains',
    'options.allowed.title': 'Allowed Domains',
    'options.allowed.subtitle': 'Only downloads from these domains will be captured',
    'options.allowed.placeholder': 'Add domain (e.g. mydomain.com)',
    'options.allowed.emptyCaptureAll': 'Capture all is active',
    'options.allowed.empty': 'No allowed domains (everything will be captured)',
    'options.paused.title': 'Paused Domains',
    'options.paused.subtitle': 'Temporary pause per domain',
    'options.paused.search': 'Search paused domain...',
    'options.paused.empty': 'No paused domains',
    'options.paused.badge': 'PAUSED',
    'options.paused.resume': 'Resume',
    'options.paused.pause': 'Pause',
    'options.stats.title': 'Statistics',
    'options.stats.subtitle': 'Capture summary',
    'options.stats.today': 'Today',
    'options.stats.total': 'Total',
    'options.stats.domains': 'Domains',
    'options.stats.uniqueDomains': 'Unique domains',
    'options.stats.search': 'Search domain...',
    'options.stats.empty': 'No statistics',
    'options.stats.reset': 'Reset statistics',

    // Background
    'background.captureMenu': 'Capture with Velox',
    'background.capturedNotification': 'Captured: {{domain}}',

    // Panel
    'panel.title': 'Side Panel',
  },
  es: {
    // Common
    'common.back': 'Volver',
    'common.add': 'Añadir',
    'common.delete': 'Eliminar',
    'common.download': 'Descargar',
    'common.today': 'Hoy',
    'common.total': 'Total',
    'common.domains': 'Dominios',

    // Popup
    'popup.connecting': 'Conectando con Velox…',
    'popup.mediaDetected': 'Multimedia detectado',
    'popup.mediaFoundOne': '1 elemento encontrado',
    'popup.mediaFoundMany': '{{count}} elementos encontrados',
    'popup.scanAgain': 'Escanear de nuevo',
    'popup.noMedia': 'No se detectó multimedia',
    'popup.noMediaHint': 'Navega a una página con video/audio',
    'popup.blockedSites': 'Sitios bloqueados',
    'popup.blockedSitesDesc': 'Velox ignorará descargas de estos dominios',
    'popup.domainPlaceholder': 'dominio.com',
    'popup.noBlockedDomains': 'Sin dominios bloqueados',
    'popup.globalCapture': 'Captura Global',
    'popup.globalCaptureActive': 'Interceptando descargas del navegador',
    'popup.globalCaptureInactive': 'Captura desactivada globalmente',
    'popup.pauseActive': 'Pausa activa',
    'popup.captureInProgress': 'Captura en curso',
    'popup.pauseActiveDesc': 'Las descargas no serán capturadas',
    'popup.pauseInactiveDesc': 'Las descargas serán interceptadas',
    'popup.currentSite': 'Sitio actual',
    'popup.blockedBadge': 'BLOQUEADO',
    'popup.reactivateSite': 'Reactivar captura en este sitio',
    'popup.disableSite': 'Desactivar en este sitio',
    'popup.mediaTab': 'Media ({{count}})',
    'popup.blockedTab': 'Bloqueados ({{count}})',
    'popup.statusInactive': 'INACTIVO',
    'popup.statusPaused': 'PAUSADO',
    'popup.statusActive': 'ACTIVO',
    'popup.fallbackName': 'media',
    'popup.language': 'Cambiar idioma',
    'popup.settings': 'Abrir configuración',

    // Options
    'options.loading': 'Cargando configuración…',
    'options.nav.general': 'General',
    'options.nav.blocked': 'Bloqueados',
    'options.nav.allowed': 'Permitidos',
    'options.nav.paused': 'En pausa',
    'options.nav.stats': 'Estadísticas',
    'options.general.title': 'Configuración General',
    'options.general.subtitle': 'Controla el funcionamiento de Velox Downloader',
    'options.general.captureEnabled': 'Captura habilitada',
    'options.general.captureEnabledDesc': 'Activa o desactiva la captura de descargas',
    'options.general.globalPause': 'Pausa global',
    'options.general.globalPauseDesc': 'Detiene todas las capturas temporalmente',
    'options.general.captureAll': 'Capturar todo',
    'options.general.captureAllDesc': 'Ignora la lista de permitidos y captura todo',
    'options.general.importExport': 'Importar / Exportar',
    'options.general.exportConfig': 'Exportar configuración',
    'options.general.importConfig': 'Importar configuración',
    'options.general.language': 'Idioma',
    'options.general.languageDesc': 'Idioma de la interfaz de la extensión',
    'options.blocked.title': 'Dominios Bloqueados',
    'options.blocked.subtitle': 'Descargas desde estos dominios nunca serán capturadas',
    'options.blocked.placeholder': 'Añadir dominio (ej: malicioso.com)',
    'options.blocked.empty': 'No hay dominios bloqueados',
    'options.allowed.title': 'Dominios Permitidos',
    'options.allowed.subtitle': 'Solo las descargas de estos dominios serán capturadas',
    'options.allowed.placeholder': 'Añadir dominio (ej: midominio.com)',
    'options.allowed.emptyCaptureAll': 'Capturar todo está activo',
    'options.allowed.empty': 'No hay dominios permitidos (se capturará todo)',
    'options.paused.title': 'Dominios en Pausa',
    'options.paused.subtitle': 'Pausa temporal por dominio',
    'options.paused.search': 'Buscar dominio pausado...',
    'options.paused.empty': 'No hay dominios en pausa',
    'options.paused.badge': 'PAUSADO',
    'options.paused.resume': 'Reanudar',
    'options.paused.pause': 'Pausar',
    'options.stats.title': 'Estadísticas',
    'options.stats.subtitle': 'Resumen de capturas',
    'options.stats.today': 'Hoy',
    'options.stats.total': 'Total',
    'options.stats.domains': 'Dominios',
    'options.stats.uniqueDomains': 'Dominios únicos',
    'options.stats.search': 'Buscar dominio...',
    'options.stats.empty': 'No hay estadísticas',
    'options.stats.reset': 'Reiniciar estadísticas',

    // Background
    'background.captureMenu': 'Capturar con Velox',
    'background.capturedNotification': 'Capturado: {{domain}}',

    // Panel
    'panel.title': 'Panel lateral',
  },
};

const LANG_KEY = 'velox_language';

export function detectBrowserLang(): Lang {
  try {
    const ui = (typeof browser !== 'undefined' && browser.i18n?.getUILanguage?.()) || navigator.language || '';
    return ui.toLowerCase().startsWith('es') ? 'es' : 'en';
  } catch {
    return DEFAULT_LANG;
  }
}

export async function getStoredLang(): Promise<Lang> {
  try {
    const stored = (await browser.storage.local.get(LANG_KEY)) as Record<string, unknown>;
    if (stored?.[LANG_KEY] === 'es' || stored?.[LANG_KEY] === 'en') {
      return stored[LANG_KEY] as Lang;
    }
  } catch { /* ignore */ }
  return detectBrowserLang();
}

export async function setStoredLang(lang: Lang): Promise<void> {
  try {
    await browser.storage.local.set({ [LANG_KEY]: lang });
  } catch { /* ignore */ }
}

export function translate(lang: Lang, key: string, vars?: Record<string, string | number>): string {
  const dict = messages[lang] || messages.en;
  let str = dict[key] ?? messages.en[key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replace(new RegExp(`\\{\\{${k}\\}\\}`, 'g'), String(v));
    }
  }
  return str;
}
