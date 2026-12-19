// ============================================================
// Velox Downloader V2 - Background Service Worker
// Persistent native connection + capture filter system
// ============================================================

import { getStoredLang, translate } from '../../i18n';

console.log('Velox Downloader V2 - Background script loaded');

// ============================================================
// TypeScript Interfaces
// ============================================================

interface VeloxConfig {
  enabled: boolean;
  globalPause: boolean;
  blockedDomains: string[];
  allowedDomains: string[]; // Retained for backwards compatibility but unused
  domainPause: Record<string, boolean>;
  captureAll: boolean; // Retained for backwards compatibility but unused
}

interface DownloadItem {
  id?: number;
  url?: string;
  filename?: string;
  mime?: string;
  totalBytes?: number;
  referrer?: string;
  finalUrl?: string;
}

interface StatsData {
  today: number;
  total: number;
  domains: string[];
  lastDate?: string;
}

// ============================================================
// Default Configuration
// ============================================================

const DEFAULT_CONFIG: VeloxConfig = {
  enabled: true,
  globalPause: false,
  blockedDomains: [],
  allowedDomains: [],
  domainPause: {},
  captureAll: false,
};

const DEFAULT_STATS: StatsData = {
  today: 0,
  total: 0,
  domains: [],
};

// ============================================================
// Storage Keys
// ============================================================

const CONFIG_KEY = 'velox_config';
const STATS_KEY = 'velox_stats';
const NATIVE_APP_ID = 'com.velox.downloader';

// ============================================================
// Persistent Native Messaging Port
// ============================================================

let nativePort: browser.runtime.Port | null = null;
let pendingRequests = new Map<string, (response: any) => void>();
let requestIdCounter = 0;
let cachedConfig: VeloxConfig | null = null;

// Bypass URLs cache for rejected downloads
const bypassUrls = new Set<string>();

// Media detection cache: tabId → detected media items
interface DetectedMediaItem {
  url: string;
  type: 'video' | 'audio' | 'hls' | 'dash' | 'unknown';
  mimeType?: string;
  filename?: string;
  pageUrl: string;
  pageTitle: string;
  size?: { width?: number; height?: number };
  duration?: number;
  thumbnail?: string;
}
const detectedMediaCache = new Map<number, DetectedMediaItem[]>();

async function updateMediaBadge(): Promise<void> {
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    if (!tabs[0]?.id) return;
    const items = detectedMediaCache.get(tabs[0].id) || [];
    const count = items.length;
    if (count > 0) {
      await browser.action.setBadgeText({ text: String(count) });
      await browser.action.setBadgeBackgroundColor({ color: '#00E5FF' });
    } else {
      await browser.action.setBadgeText({ text: '' });
    }
  } catch { /* ignore */ }
}

async function addDetectedMedia(tabId: number, media: DetectedMediaItem[]): Promise<void> {
  const existing = detectedMediaCache.get(tabId) || [];
  const seen = new Set(existing.map(m => m.url));
  const fresh = media.filter(m => !seen.has(m.url));
  if (fresh.length === 0) return;
  detectedMediaCache.set(tabId, [...existing, ...fresh]);
  await updateMediaBadge();
}

function connectNative(): void {
  if (nativePort) {
    try { nativePort.disconnect(); } catch (_) { /* ignore */ }
    nativePort = null;
  }

  try {
    nativePort = browser.runtime.connectNative(NATIVE_APP_ID);
    console.log('connected to native app');

    nativePort.onMessage.addListener((response: any) => {
      // Route response to pending request if requestId matches
      if (response?.requestId && pendingRequests.has(response.requestId)) {
        const resolve = pendingRequests.get(response.requestId)!;
        pendingRequests.delete(response.requestId);
        resolve(response);
      } else if (response?.data) {
        // Handle spontaneous messages from the native app
        handleAppNotification(response.data);
      }
    });

    nativePort.onDisconnect.addListener(() => {
      console.log('native port disconnected');
      nativePort = null;
      // Reject all pending requests
      for (const [, resolve] of pendingRequests) {
        resolve({ success: false, error: 'disconnected' });
      }
      pendingRequests.clear();
      // No auto-reconnect: the port is re-created lazily by sendViaPort() on
      // the next captured download. Reconnecting eagerly here would keep
      // waking up / launching the native app in the background.
    });
  } catch (error) {
    console.error('failed to connect native:', error);
    nativePort = null;
  }
}

function sendViaPort(message: Record<string, unknown>, timeoutMs = 30000): Promise<any> {
  return new Promise((resolve) => {
    if (!nativePort) {
      connectNative();
      if (!nativePort) {
        resolve({ success: false, error: 'not connected' });
        return;
      }
    }

    const requestId = String(++requestIdCounter);
    const timeout = setTimeout(() => {
      pendingRequests.delete(requestId);
      resolve({ success: false, error: 'timeout' });
    }, timeoutMs);

    pendingRequests.set(requestId, (response: any) => {
      clearTimeout(timeout);
      resolve(response);
    });

    try {
      nativePort.postMessage({ ...message, requestId });
    } catch (error) {
      clearTimeout(timeout);
      pendingRequests.delete(requestId);
      resolve({ success: false, error: String(error) });
    }
  });
}

// ============================================================
// Spontaneous App Notification Handler (Bypass / Domain Sync)
// ============================================================

async function handleAppNotification(data: any): Promise<void> {
  console.log('Received spontaneous notification from native app:', data);
  if (!data?.type) return;

  switch (data.type) {
    case 'browser_download': {
      if (data.url) {
        console.log('App requested browser fallback download for:', data.url);
        bypassUrls.add(data.url);
        try {
          await browser.downloads.download({
            url: data.url,
          });
        } catch (err) {
          console.error('Failed to trigger browser fallback download:', err);
          bypassUrls.delete(data.url);
        }
      }
      break;
    }
    case 'sync_blocked_domains': {
      if (Array.isArray(data.blockedDomains)) {
        console.log('Syncing blocked domains from app to extension:', data.blockedDomains);
        const config = await loadConfig();
        config.blockedDomains = data.blockedDomains;
        // Save to storage using direct API so we don't trigger infinite loop postMessage
        await browser.storage.local.set({ [CONFIG_KEY]: config });
        
        // Broadcast local message to update open popup UI
        try {
          await browser.runtime.sendMessage({ type: 'config_updated', config });
        } catch (_) { /* popup might be closed */ }
      }
      break;
    }
  }
}

// ============================================================
// Utility Functions
// ============================================================

function extractDomain(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().replace(/^www\./, '');
}

async function loadConfig(): Promise<VeloxConfig> {
  if (cachedConfig) return cachedConfig;
  try {
    const result = await browser.storage.local.get(CONFIG_KEY);
    cachedConfig = (result[CONFIG_KEY] as VeloxConfig) || DEFAULT_CONFIG;
    return cachedConfig;
  } catch {
    return DEFAULT_CONFIG;
  }
}

async function loadStats(): Promise<StatsData> {
  try {
    const result = await browser.storage.local.get(STATS_KEY);
    const stats = (result[STATS_KEY] as StatsData) || undefined;
    if (stats) {
      const today = new Date().toDateString();
      if (!stats.lastDate || stats.lastDate !== today) {
        stats.today = 0;
        stats.lastDate = today;
      }
      return stats;
    }
  } catch { /* fall through */ }
  return { ...DEFAULT_STATS, lastDate: new Date().toDateString() };
}

async function saveConfig(config: VeloxConfig): Promise<void> {
  cachedConfig = config;
  await browser.storage.local.set({ [CONFIG_KEY]: config });

  // Sync blocked domains to the native app!
  try {
    if (nativePort) {
      nativePort.postMessage({
        type: 'sync_blocked_domains',
        payload: {
          blockedDomains: config.blockedDomains,
        }
      });
    }
  } catch (error) {
    console.error('Failed to sync config to native app:', error);
  }
}

async function saveStats(stats: StatsData): Promise<void> {
  await browser.storage.local.set({ [STATS_KEY]: stats });
}

async function getActiveTabUrl(): Promise<string> {
  try {
    const tabs = await browser.tabs.query({ active: true, currentWindow: true });
    return tabs[0]?.url || '';
  } catch {
    return '';
  }
}

// ============================================================
// Core: shouldCapture Logic
// ============================================================

async function shouldCapture(download: DownloadItem): Promise<{
  capture: boolean;
  reason: string;
  domain: string;
}> {
  const domain = extractDomain(download.url || '');

  // 1. Bypass checks for rejected downloads
  if (download.url && bypassUrls.has(download.url)) {
    bypassUrls.delete(download.url);
    return { capture: false, reason: 'bypass URL requested by user rejection', domain };
  }
  if (download.finalUrl && bypassUrls.has(download.finalUrl)) {
    bypassUrls.delete(download.finalUrl);
    return { capture: false, reason: 'bypass final URL requested by user rejection', domain };
  }

  const config = await loadConfig();

  if (!config.enabled) {
    return { capture: false, reason: 'capture disabled', domain };
  }
  if (config.globalPause) {
    return { capture: false, reason: 'global pause active', domain };
  }

  const normalizedDomain = normalizeDomain(domain);
  if (config.domainPause[normalizedDomain]) {
    return { capture: false, reason: `domain paused: ${domain}`, domain };
  }

  // Check blocked domains (only filter list kept)
  for (const blocked of config.blockedDomains) {
    const nb = normalizeDomain(blocked);
    if (normalizedDomain === nb || normalizedDomain.endsWith('.' + nb)) {
      return { capture: false, reason: `blocked: ${domain}`, domain };
    }
  }

  return { capture: true, reason: 'approved', domain };
}

// ============================================================
// Send to Native App (via persistent port)
// ============================================================

async function sendToNativeApp(download: DownloadItem, pageUrl: string): Promise<boolean> {
  // Capture cookies for the download domain to bypass Cloudflare/auth walls
  let cookies = '';
  try {
    const domain = extractDomain(download.finalUrl || download.url || '');
    if (domain) {
      const parts = domain.split('.');
      // Run domain + parent-domain cookie queries in parallel to cut latency
      const queries: Promise<any[]>[] = [browser.cookies.getAll({ domain })];
      if (parts.length > 2) {
        queries.push(browser.cookies.getAll({ domain: '.' + parts.slice(-2).join('.') }));
      }
      const results = await Promise.all(queries);
      const allCookies = results.flat();
      if (allCookies.length > 0) {
        cookies = allCookies.map(c => `${c.name}=${c.value}`).join('; ');
      }
    }
  } catch (err) {
    console.warn('Failed to capture cookies:', err);
  }

  const payload = {
    type: 'new_download',
    payload: {
      url: download.finalUrl || download.url,
      filename: download.filename,
      mime: download.mime,
      totalBytes: download.totalBytes,
      size: download.totalBytes,
      referrer: pageUrl || download.referrer,
      domain: extractDomain(download.url || ''),
      cookies,
      timestamp: new Date().toISOString(),
    },
  };

  const response = await sendViaPort(payload);
  if (response && (response.success === true || response.message === 'success')) {
    return true;
  }
  console.log('native response:', response?.message || response);
  return false;
}

// ============================================================
// Update Stats
// ============================================================

async function incrementStats(domain: string): Promise<void> {
  const stats = await loadStats();
  stats.today += 1;
  stats.total += 1;
  if (!stats.domains.includes(domain)) {
    stats.domains.push(domain);
  }
  await saveStats(stats);
}

// ============================================================
// Download Listener - Main Filter Logic
// ============================================================

browser.downloads.onCreated.addListener(async (download: DownloadItem) => {
  if (!download.id || !download.url) return;

  console.log('new download detected:', download.url);

  const { capture, reason, domain } = await shouldCapture(download);

  if (!capture) {
    console.log('skipping:', reason);
    return;
  }

  // DownloadItem.referrer is often already available — avoid an extra tabs.query when possible
  const pageUrl = download.referrer || await getActiveTabUrl();
  const success = await sendToNativeApp(download, pageUrl);

  if (success) {
    try {
      await browser.downloads.cancel(download.id);
      console.log('download cancelled:', download.id);
      await incrementStats(domain);
    } catch (error) {
      console.error('error cancelling download:', error);
    }
  }
});

// ============================================================
// Context Menu for Manual Capture
// ============================================================
async function setupContextMenu(): Promise<void> {
  const lang = await getStoredLang();
  try {
    browser.contextMenus.removeAll(() => {
      browser.contextMenus.create({
        id: 'velox-manual-capture',
        title: translate(lang, 'background.captureMenu'),
        contexts: ['link', 'page'],
      });
    });
  } catch (_) { /* ignore */ }
}

setupContextMenu();

// Update context menu label when the user changes the extension language
// and keep the in-memory config cache in sync with changes from popup/options.
browser.storage?.onChanged?.addListener((changes, area) => {
  if (area !== 'local') return;
  if (changes[CONFIG_KEY]) {
    cachedConfig = (changes[CONFIG_KEY].newValue as VeloxConfig) || DEFAULT_CONFIG;
  }
  if (changes.velox_language) {
    setupContextMenu();
  }
});

browser.contextMenus?.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId !== 'velox-manual-capture') return;

  const url = info.linkUrl || info.pageUrl;
  if (!url) return;

  try {
    const urlObj = new URL(url);
    if (!['http:', 'https:'].includes(urlObj.protocol)) return;
  } catch {
    return;
  }

  const domain = extractDomain(url);
  const pageUrl = tab?.url || info.pageUrl || '';

  const download: DownloadItem = {
    url,
    filename: (() => {
      try {
        const path = new URL(url).pathname;
        return (path.split('/').pop() || 'download').replace(/[<>:"/\\|?*]/g, '_');
      } catch {
        return 'download';
      }
    })(),
    referrer: pageUrl,
  };

  const success = await sendToNativeApp(download, pageUrl);

  if (success) {
    await incrementStats(domain);
    const lang = await getStoredLang();
    browser.notifications?.create({
      type: 'basic',
      iconUrl: 'icon-128.png',
      title: 'Velox Downloader',
      message: translate(lang, 'background.capturedNotification', { domain }),
    });
  }
});

// ============================================================
// Message Listener (from popup/options)
// ============================================================

browser.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender).then(sendResponse);
  return true;
});

async function handleMessage(message: { type: string; payload?: unknown }, sender?: any): Promise<unknown> {
  switch (message.type) {
    case 'get_config': {
      const config = await loadConfig();
      return { success: true, config };
    }
    case 'set_config': {
      const config = message.payload as Partial<VeloxConfig>;
      const current = await loadConfig();
      await saveConfig({ ...current, ...config });
      return { success: true };
    }
    case 'get_stats': {
      const stats = await loadStats();
      return { success: true, stats };
    }
    case 'toggle_enabled': {
      const config = await loadConfig();
      config.enabled = !config.enabled;
      await saveConfig(config);
      return { success: true, enabled: config.enabled };
    }
    case 'toggle_global_pause': {
      const config = await loadConfig();
      config.globalPause = !config.globalPause;
      await saveConfig(config);
      return { success: true, globalPause: config.globalPause };
    }
    case 'export_config': {
      const config = await loadConfig();
      const stats = await loadStats();
      return { success: true, data: { config, stats } };
    }
    case 'import_config': {
      const data = message.payload as { config: VeloxConfig; stats?: StatsData };
      if (data.config) await saveConfig(data.config);
      if (data.stats) await saveStats(data.stats);
      return { success: true };
    }
    case 'reset_stats': {
      await saveStats(DEFAULT_STATS);
      return { success: true };
    }
    case 'media_detected': {
      const payload = message.payload as { media: DetectedMediaItem[]; pageUrl: string; pageTitle: string } | undefined;
      if (!payload?.media?.length) return { success: false, error: 'empty payload' };

      // Use the sender tab id when available (avoids a tabs.query and works
      // correctly when the user switched tabs while media was being detected).
      try {
        if (sender?.tab?.id != null) {
          await addDetectedMedia(sender.tab.id, payload.media);
        } else {
          const tabs = await browser.tabs.query({ active: true, currentWindow: true });
          if (tabs[0]?.id) {
            await addDetectedMedia(tabs[0].id, payload.media);
          }
        }
      } catch { /* ignore */ }

      return { success: true, count: payload.media.length };
    }
    case 'get_detected_media': {
      try {
        const tabs = await browser.tabs.query({ active: true, currentWindow: true });
        const tabId = tabs[0]?.id;
        const media = tabId ? detectedMediaCache.get(tabId) || [] : [];
        return { success: true, media };
      } catch {
        return { success: true, media: [] };
      }
    }
    case 'download_media': {
      const item = message.payload as { url: string; filename?: string; pageUrl?: string } | undefined;
      if (!item?.url) return { success: false, error: 'missing url' };

      const download: DownloadItem = {
        url: item.url,
        filename: item.filename,
        referrer: item.pageUrl || '',
      };

      const success = await sendToNativeApp(download, item.pageUrl || '');
      if (success) {
        const domain = extractDomain(item.url);
        await incrementStats(domain);
      }
      return { success };
    }
    default:
      return { success: false, error: 'Unknown message type' };
  }
}

// ============================================================
// Initialize
// ============================================================

async function init(): Promise<void> {
  const config = await loadConfig();
  await saveConfig(config);

  // Native connection is established lazily via sendViaPort()
  // when a download is actually captured. This prevents launching
  // the desktop app unnecessarily on extension startup.

  console.log('Velox Downloader initialized');
}

init().catch(console.error);
