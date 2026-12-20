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

export type DownloadState = "in_progress" | "interrupted" | "complete";

export interface DownloadItem {
  id?: number;
  url?: string;
  filename?: string;
  mime?: string;
  totalBytes?: number;
  fileSize?: number;
  referrer?: string;
  finalUrl?: string;
  state?: DownloadState;
  startTime?: string;
  bytesReceived?: number;
  endTime?: string;
  paused?: boolean;
  canResume?: boolean;
  error?: string;
  incognito?: boolean;
  cookieStoreId?: string;
}

export interface StringDelta {
  previous?: string;
  current?: string;
}

export interface NumberDelta {
  previous?: number;
  current?: number;
}

export interface BooleanDelta {
  previous?: boolean;
  current?: boolean;
}

export interface DownloadDelta {
  id: number;
  url?: StringDelta;
  finalUrl?: StringDelta;
  filename?: StringDelta;
  danger?: StringDelta;
  mime?: StringDelta;
  startTime?: StringDelta;
  endTime?: StringDelta;
  state?: {
    previous?: DownloadState;
    current?: DownloadState;
  };
  canResume?: BooleanDelta;
  paused?: BooleanDelta;
  error?: StringDelta;
  totalBytes?: NumberDelta;
  fileSize?: NumberDelta;
  exists?: BooleanDelta;
}

export interface CaptureDecision {
  capture: boolean;
  reason?: string;
  domain: string;
}

interface SessionStorageData {
  seenIds?: number[];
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

const EXTENSION_START_TIME = Date.now() - 5000;
const MIN_SIZE_BYTES = 5 * 1024 * 1024;
const PENDING_SIZE_POLL_MS = 150;
const PENDING_SIZE_TIMEOUT_MS = 10000;
const pendingSizeIds = new Set<number>();
const pendingSizePolling = new Set<number>();
const processingDownloadIds = new Set<number>();

interface DeterminingFilenameEvent {
  addListener(
    listener: (download: DownloadItem, suggest: () => void) => boolean | void,
  ): void;
}

const downloadsWithDeterminingFilename = browser.downloads as typeof browser.downloads & {
  onDeterminingFilename?: DeterminingFilenameEvent;
};
const chromeDownloadsWithDeterminingFilename = (
  typeof chrome !== 'undefined' ? chrome.downloads : undefined
) as { onDeterminingFilename?: DeterminingFilenameEvent } | undefined;
const determiningFilenameEvent =
  downloadsWithDeterminingFilename.onDeterminingFilename ??
  chromeDownloadsWithDeterminingFilename?.onDeterminingFilename;
const supportsDeterminingFilename = typeof determiningFilenameEvent?.addListener === 'function';

// ============================================================
// Storage Keys
// ============================================================

const CONFIG_KEY = 'velox_config';
const STATS_KEY = 'velox_stats';
const PENDING_DOWNLOADS_KEY = 'velox_pending_downloads';
const NATIVE_APP_ID = 'com.velox.downloader';

interface PendingNativeDownload {
  id: string;
  url: string;
  filename?: string;
  referrer?: string;
  browserDownloadId?: number;
  state?: 'waiting' | 'canceling' | 'canceled';
  createdAt: number;
}

// ============================================================
// Persistent Native Messaging Port
// ============================================================

interface AppNotification {
  type?: string;
  id?: string;
  ids?: unknown[];
  url?: string;
  reason?: string;
  blockedDomains?: string[];
}

interface NativeResponse {
  success?: boolean;
  message?: string;
  error?: string;
  requestId?: string;
  data?: AppNotification;
}

type NativePort = ReturnType<typeof browser.runtime.connectNative>;
type NativePortWithError = NativePort & {
  error?: { message?: string };
  onError?: { addListener?: (listener: (err: unknown) => void) => void };
};

let nativePort: NativePort | null = null;
let pendingRequests = new Map<string, (response: NativeResponse) => void>();
let requestIdCounter = 0;
let cachedConfig: VeloxConfig | null = null;

// Intercepted downloads sent to Velox that are not settled (accepted/rejected) yet.
let pendingNativeDownloads = new Map<string, PendingNativeDownload>();
let pendingDownloadsLoaded: Promise<void> | null = null;
const resumingPendingIds = new Set<string>();
const handledPendingIds = new Set<string>();
const cancelOperations = new Map<string, Promise<void>>();
let lastNativeMessageAt = Date.now();
let nativeWatchdogTimer: ReturnType<typeof setInterval> | null = null;
let nativeWatchdogBusy = false;

// Bypass URLs cache for rejected/resumed downloads
const bypassUrls = new Set<string>();

async function ensurePendingDownloadsLoaded(): Promise<void> {
  if (!pendingDownloadsLoaded) {
    pendingDownloadsLoaded = (async () => {
      try {
        const stored = await browser.storage.session.get(PENDING_DOWNLOADS_KEY);
        const items = stored[PENDING_DOWNLOADS_KEY] as PendingNativeDownload[] | undefined;
        if (Array.isArray(items)) {
          for (const item of items) {
            if (item?.id && item.url && !pendingNativeDownloads.has(item.id)) {
              pendingNativeDownloads.set(item.id, item);
            }
          }
        }
      } catch (error) {
        console.warn('Failed to load pending native downloads:', error);
      }
    })();
  }
  return pendingDownloadsLoaded;
}

async function savePendingNativeDownloads(): Promise<void> {
  try {
    await browser.storage.session.set({
      [PENDING_DOWNLOADS_KEY]: Array.from(pendingNativeDownloads.values()),
    });
  } catch (error) {
    console.warn('Failed to save pending native downloads:', error);
  }
}

const PENDING_HEARTBEAT_TIMEOUT_MS = 10000;

function stopPendingWatchdogIfIdle(): void {
  if (pendingNativeDownloads.size === 0 && nativeWatchdogTimer) {
    clearInterval(nativeWatchdogTimer);
    nativeWatchdogTimer = null;
  }
}

function ensurePendingWatchdog(): void {
  if (nativeWatchdogTimer) return;
  nativeWatchdogTimer = setInterval(() => { void checkPendingWatchdog(); }, 3000);
}

async function checkPendingWatchdog(): Promise<void> {
  await ensurePendingDownloadsLoaded();
  if (pendingNativeDownloads.size === 0) {
    stopPendingWatchdogIfIdle();
    return;
  }
  if (nativeWatchdogBusy) return;
  if (Date.now() - lastNativeMessageAt < PENDING_HEARTBEAT_TIMEOUT_MS) return;
  nativeWatchdogBusy = true;
  try {
    const port = nativePort;
    if (!port) {
      const snapshot = Array.from(pendingNativeDownloads.values());
      await resumeAllPendingDownloads('native port unavailable', snapshot);
      stopPendingWatchdogIfIdle();
      return;
    }
    const response = await sendViaPort({ type: 'ping' }, 2500);
    if (response && response.success === true) {
      lastNativeMessageAt = Date.now();
      return;
    }
    if (nativePort === port) {
      finishNativeSession(port, 'app not responding', 'heartbeat ping failed');
    }
  } finally {
    nativeWatchdogBusy = false;
  }
}

function finishNativeSession(port: NativePort | null, errorReason: string, logReason: string): void {
  if (port != null && nativePort !== port) return;
  console.log('native session ended:', logReason);
  const deadPort = nativePort;
  nativePort = null;
  const snapshot = Array.from(pendingNativeDownloads.values());
  for (const [, resolve] of pendingRequests) {
    resolve({ success: false, error: errorReason });
  }
  pendingRequests.clear();
  if (deadPort) {
    try { deadPort.disconnect(); } catch { /* ignore */ }
  }
  void resumeAllPendingDownloads(errorReason, snapshot);
}

async function registerPendingDownload(record: PendingNativeDownload): Promise<void> {
  await ensurePendingDownloadsLoaded();
  pendingNativeDownloads.set(record.id, record);
  lastNativeMessageAt = Date.now();
  ensurePendingWatchdog();
  await savePendingNativeDownloads();
}

async function unregisterPendingDownload(id: string): Promise<void> {
  await ensurePendingDownloadsLoaded();
  if (pendingNativeDownloads.delete(id)) {
    await savePendingNativeDownloads();
  }
  stopPendingWatchdogIfIdle();
}

async function cancelBrowserOriginal(browserDownloadId: number): Promise<void> {
  try {
    await browser.downloads.cancel(browserDownloadId);
  } catch { /* already cancelled */ }
  try {
    await browser.downloads.erase({ id: browserDownloadId });
  } catch { /* already erased */ }
}

async function finishAcceptedDownloads(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await ensurePendingDownloadsLoaded();
  let changed = false;
  for (const id of ids) {
    if (handledPendingIds.has(id)) continue;
    handledPendingIds.add(id);
    const record = pendingNativeDownloads.get(id);
    if (!record) continue;
    pendingNativeDownloads.delete(id);
    changed = true;
    if (record.browserDownloadId != null) {
      const op = cancelOperations.get(id);
      if (op) {
        try { await op; } catch { /* ignore */ }
      } else if (record.state !== 'canceled') {
        await cancelBrowserOriginal(record.browserDownloadId);
      }
    }
  }
  if (changed) await savePendingNativeDownloads();
  stopPendingWatchdogIfIdle();
}

async function resumePendingDownload(record: PendingNativeDownload, reason: string, force = false): Promise<void> {
  await ensurePendingDownloadsLoaded();
  if (resumingPendingIds.has(record.id) || handledPendingIds.has(record.id)) return;
  const existed = pendingNativeDownloads.delete(record.id);
  if (!existed && !force) return;
  handledPendingIds.add(record.id);
  resumingPendingIds.add(record.id);
  if (existed) await savePendingNativeDownloads();
  stopPendingWatchdogIfIdle();

  console.log(`Resuming pending download in browser (${reason}):`, record.url);

  const state = record.state ?? 'waiting';

  try {
    if (record.browserDownloadId != null) {
      if (state === 'canceling') {
        const op = cancelOperations.get(record.id);
        if (op) {
          try { await op; } catch { /* ignore */ }
        } else {
          // The extension worker restarted mid-cancel: finish cancelling the old entry.
          await cancelBrowserOriginal(record.browserDownloadId);
        }
        // Old browser entry is cancelled/erased -> start a fresh download below.
      } else if (state === 'waiting') {
        // The app never acknowledged the capture (or the channel dropped before cancelling):
        // the original browser download is still the only copy, so leave it running.
        try {
          const results = await browser.downloads.search({ id: record.browserDownloadId });
          const item = results?.[0];
          if (item) {
            if (item.state === 'complete') return;
            if (item.state === 'interrupted' && item.canResume === false) {
              await cancelBrowserOriginal(record.browserDownloadId);
              // Fall through to start a fresh download.
            } else if (item.state === 'in_progress' && !item.paused) {
              return;
            } else {
              try {
                await browser.downloads.resume(record.browserDownloadId);
              } catch { /* cannot resume; avoid duplicating */ }
              return;
            }
          }
        } catch (error) {
          console.warn('Could not inspect original browser download, not creating a duplicate:', error);
          return;
        }
      } else {
        // state === 'canceled': the original was cancelled/erased; start a new download.
        try {
          const results = await browser.downloads.search({ id: record.browserDownloadId });
          if (results?.[0]) await cancelBrowserOriginal(record.browserDownloadId);
        } catch { /* ignore */ }
      }
    }

    // No original browser download, or it was cancelled/erased: start a new one.
    bypassUrls.add(record.url);
    try {
      await browser.downloads.download({ url: record.url });
    } catch (error) {
      console.error('Failed to resume download in browser:', error);
      bypassUrls.delete(record.url);
    }
  } finally {
    resumingPendingIds.delete(record.id);
  }
}

async function resumeAllPendingDownloads(reason: string, snapshot?: PendingNativeDownload[]): Promise<void> {
  await ensurePendingDownloadsLoaded();
  const records = snapshot ?? Array.from(pendingNativeDownloads.values());
  for (const record of records) {
    await resumePendingDownload(record, reason, true);
  }
}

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
    try { nativePort.disconnect(); } catch { /* ignore */ }
    nativePort = null;
  }

  try {
    const port = browser.runtime.connectNative(NATIVE_APP_ID);
    nativePort = port;
    console.log('connected to native app');

    // En Firefox / algunos polyfills existe port.error; en Chromium va por runtime.lastError
    const portWithError = port as NativePortWithError;
    if ('error' in port) {
      portWithError.onError?.addListener?.((err: unknown) => {
        console.warn('native port error:', err);
      });
    }

    port.onMessage.addListener((response: NativeResponse) => {
      lastNativeMessageAt = Date.now();
      if (response?.requestId && pendingRequests.has(response.requestId)) {
        const resolve = pendingRequests.get(response.requestId)!;
        pendingRequests.delete(response.requestId);
        resolve(response);
      } else if (response?.data) {
        handleAppNotification(response.data);
      }
    });

    port.onDisconnect.addListener((disconnectedPort?: unknown) => {
      // Consumir lastError SIEMPRE en el primer renglón del callback
      const chromeLastError =
        typeof chrome !== 'undefined' ? chrome.runtime?.lastError : undefined;
      const browserLastError = browser.runtime?.lastError;
      const disconnectedWithError = disconnectedPort as NativePortWithError | undefined;
      const portError = disconnectedWithError?.error ?? portWithError.error;

      const reason =
        chromeLastError?.message ??
        browserLastError?.message ??
        portError?.message ??
        'disconnected';

      if (nativePort !== port) return;
      // The app closed or the native channel broke: resume every download that
      // was never confirmed/accepted so nothing is lost in the browser.
      finishNativeSession(port, reason, `native port disconnected: ${reason}`);
    });
  } catch (error) {
    console.error('failed to connect native:', error);
    nativePort = null;
  }
}

function sendViaPort(message: Record<string, unknown>, timeoutMs = 30000): Promise<NativeResponse> {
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

    pendingRequests.set(requestId, (response: NativeResponse) => {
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

async function handleAppNotification(data: AppNotification): Promise<void> {
  console.log('Received spontaneous notification from native app:', data);
  if (!data?.type) return;

  switch (data.type) {
    case 'browser_download': {
      if (data.id) {
        await ensurePendingDownloadsLoaded();
        const record = pendingNativeDownloads.get(data.id);
        if (record) {
          await resumePendingDownload(record, 'rejected by app');
        }
        // Unknown/already settled id: ignore to avoid duplicating an accepted download.
        break;
      }
      // Legacy fallback for notifications without an id.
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
    case 'download_accepted': {
      const ids: string[] = Array.isArray(data.ids)
        ? data.ids.filter((id: unknown): id is string => typeof id === 'string')
        : (typeof data.id === 'string' ? [data.id] : []);
      await finishAcceptedDownloads(ids);
      break;
    }
    case 'app_closing': {
      // Explicit shutdown notification from the app (normal quit / update restart):
      // resume pending downloads immediately instead of waiting for the OS to close the port.
      finishNativeSession(null, 'app closing', `app closing (${data.reason ?? 'normal'})`);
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
        } catch { /* popup might be closed */ }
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

async function sendToNativeApp(
  download: DownloadItem,
  pageUrl: string,
  browserDownloadId?: number,
): Promise<{ success: boolean; pendingId: string }> {
  // Capture cookies for the download domain to bypass Cloudflare/auth walls
  let cookies = '';
  try {
    const domain = extractDomain(download.finalUrl || download.url || '');
    if (domain) {
      const parts = domain.split('.');
      // Run domain + parent-domain cookie queries in parallel to cut latency
      const queries = [browser.cookies.getAll({ domain })];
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

  const sentUrl = download.finalUrl || download.url || '';
  const pendingId = (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function')
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  // Track before sending so a disconnect while the request is in flight cannot lose the download.
  await registerPendingDownload({
    id: pendingId,
    url: sentUrl,
    filename: download.filename,
    referrer: pageUrl || download.referrer,
    browserDownloadId,
    state: 'waiting',
    createdAt: Date.now(),
  });

  const payload = {
    type: 'new_download',
    payload: {
      id: pendingId,
      url: sentUrl,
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
    return { success: true, pendingId };
  }
  console.log('native response:', response?.message || response);
  await unregisterPendingDownload(pendingId);
  return { success: false, pendingId };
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
// Helper Functions
// ============================================================

function getKnownSize(item: DownloadItem): number {
  if (typeof item.totalBytes === "number" && item.totalBytes > 0) return item.totalBytes;
  if (typeof item.fileSize === "number" && item.fileSize > 0) return item.fileSize;
  return -1;
}

async function cancelCapturedBrowserDownload(
  browserDownloadId: number,
  pendingId: string,
  releaseFilename?: () => void,
): Promise<void> {
  await ensurePendingDownloadsLoaded();
  const record = pendingNativeDownloads.get(pendingId);
  if (!record || handledPendingIds.has(pendingId)) {
    // The native channel already closed/settled this download; leave the browser download as-is.
    return;
  }
  record.browserDownloadId = browserDownloadId;
  record.state = 'canceling';

  // Call suggest() and cancel() back-to-back so Chrome never reaches its Save As
  // dialog while the browser download is being replaced by the native one.
  releaseFilename?.();
  const op = cancelBrowserOriginal(browserDownloadId);
  cancelOperations.set(pendingId, op);
  await savePendingNativeDownloads();
  try {
    await op;
  } finally {
    cancelOperations.delete(pendingId);
  }
  const current = pendingNativeDownloads.get(pendingId);
  if (current) {
    current.state = 'canceled';
    await savePendingNativeDownloads();
  }
}

async function processDownload(download: DownloadItem, releaseFilename?: () => void): Promise<void> {
  if (!download.id || !download.url) return;
  if (processingDownloadIds.has(download.id)) return;
  processingDownloadIds.add(download.id);

  try {
    // Prevent duplicate processing if the background worker restarts
    const storage = (await browser.storage.session.get("seenIds")) as SessionStorageData;
    const seenIds: number[] = storage.seenIds ?? [];
    if (seenIds.includes(download.id)) return;

    const { capture, reason, domain }: CaptureDecision = await shouldCapture(download);

    if (!capture) {
      console.log("skipping:", reason);
      return;
    }

    await browser.storage.session.set({
      seenIds: [...seenIds, download.id],
    });

    // DownloadItem.referrer is often already available — avoid an extra tabs.query when possible
    const pageUrl: string = download.referrer || (await getActiveTabUrl());
    const result = await sendToNativeApp(download, pageUrl, download.id);

    if (result.success) {
      await cancelCapturedBrowserDownload(download.id, result.pendingId, releaseFilename);
      await incrementStats(domain);
    }
  } finally {
    processingDownloadIds.delete(download.id);
  }
}

// ============================================================
// Download Listener - Main Filter Logic
// ============================================================

// Firefox reports totalBytes/fileSize as -1 in onCreated and does not fire
// onChanged when totalBytes becomes known, so poll downloads.search() until
// the browser knows the size (or enough bytes have arrived to know it is big).
function schedulePendingSizeResolution(download: DownloadItem): void {
  const id = download.id;
  if (id == null) return;
  pendingSizeIds.add(id);
  if (pendingSizePolling.has(id)) return;
  pendingSizePolling.add(id);

  void (async () => {
    const started = Date.now();
    try {
      while (pendingSizeIds.has(id) && Date.now() - started < PENDING_SIZE_TIMEOUT_MS) {
        await new Promise((resolve) => setTimeout(resolve, PENDING_SIZE_POLL_MS));
        if (!pendingSizeIds.has(id)) return;

        let item: DownloadItem | undefined;
        try {
          const results: DownloadItem[] = await browser.downloads.search({ id });
          item = results?.[0];
        } catch (error) {
          console.warn("Failed to inspect pending download:", error);
          pendingSizeIds.delete(id);
          return;
        }
        if (!item) {
          pendingSizeIds.delete(id);
          return;
        }
        if (item.state && item.state !== "in_progress") {
          pendingSizeIds.delete(id);
          console.log("skipping: download finished before size was known", item.url);
          return;
        }

        const size = getKnownSize(item);
        if (size > 0) {
          pendingSizeIds.delete(id);
          if (size < MIN_SIZE_BYTES) {
            console.log("skipping: file smaller than 5MB", size);
            return;
          }
          await processDownload(item);
          return;
        }
        if (typeof item.bytesReceived === "number" && item.bytesReceived >= MIN_SIZE_BYTES) {
          pendingSizeIds.delete(id);
          await processDownload(item);
          return;
        }
      }
      if (pendingSizeIds.has(id)) {
        pendingSizeIds.delete(id);
        console.log("skipping: could not determine download size in time");
      }
    } finally {
      pendingSizePolling.delete(id);
    }
  })();
}

// ============================================================
// Chrome: Decide before the Save As dialog
// ============================================================

// Chrome shows its Save As prompt only after every onDeterminingFilename
// listener calls suggest(). Holding suggest() until the app accepts the
// capture, then suggesting and cancelling together, prevents the dialog from
// appearing at all — even with "Ask where to save each file" enabled.
async function handleDeterminingFilename(download: DownloadItem, releaseFilename: () => void): Promise<void> {
  if (!download.id || !download.url) return;
  if (download.state && download.state !== "in_progress") return;

  const itemStart: number = new Date(download.startTime ?? 0).getTime();
  if (itemStart < EXTENSION_START_TIME) return;

  const size: number = getKnownSize(download);
  if (size > 0 && size < MIN_SIZE_BYTES) {
    console.log("skipping: file smaller than 5MB", size);
    return;
  }

  // If Chrome reports -1 there is no Content-Length to filter on; capture it
  // so the browser never prompts for a download we could handle natively.
  console.log("new download detected before save dialog:", download.url);
  await processDownload(download, releaseFilename);
}

if (supportsDeterminingFilename) {
  determiningFilenameEvent!.addListener((download, suggest) => {
    let released = false;
    const releaseFilename = () => {
      if (released) return;
      released = true;
      suggest();
    };
    void handleDeterminingFilename(download, releaseFilename)
      .catch((error) => console.error("Failed to process download before save dialog:", error))
      .finally(releaseFilename);
    return true;
  });
} else {
  // Firefox has no onDeterminingFilename; use the downloads events instead.
  browser.downloads.onCreated.addListener(async (download: DownloadItem): Promise<void> => {
    if (!download.id || !download.url) return;

    if (download.state !== "in_progress") {
      return;
    }

    const itemStart: number = new Date(download.startTime ?? 0).getTime();
    if (itemStart < EXTENSION_START_TIME) {
      return;
    }

    console.log("new download detected:", download.url);

    const size: number = getKnownSize(download);

    // The browser hasn't reported the size yet (common in Firefox)
    if (size === -1) {
      console.log("download size unknown, checking progress:", download.url);
      schedulePendingSizeResolution(download);
      return;
    }

    if (size < MIN_SIZE_BYTES) {
      console.log("skipping: file smaller than 5MB", size);
      return;
    }

    await processDownload(download);
  });

  // ============================================================
  // Download Change Listener - Deferred Size Check
  // ============================================================

  browser.downloads.onChanged.addListener(async (delta): Promise<void> => {
    if (!pendingSizeIds.has(delta.id)) return;

    // Clean up if the download finished, failed, or was cancelled before size resolved
    if (delta.state && delta.state.current !== "in_progress") {
      pendingSizeIds.delete(delta.id);
      return;
    }

    if (delta.totalBytes || delta.fileSize) {
      const newSize: number = delta.totalBytes?.current ?? delta.fileSize?.current ?? -1;

      if (newSize > 0) {
        pendingSizeIds.delete(delta.id);

        if (newSize < MIN_SIZE_BYTES) {
          console.log("skipping: file smaller than 5MB", newSize);
          return;
        }

        const results: DownloadItem[] = await browser.downloads.search({ id: delta.id });
        const fullItem: DownloadItem | undefined = results[0];
        if (fullItem) {
          await processDownload(fullItem);
        }
      }
    }
  });
}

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
  } catch { /* ignore */ }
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

  const { success } = await sendToNativeApp(download, pageUrl);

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

async function handleMessage(message: { type: string; payload?: unknown }, sender?: { tab?: { id?: number } }): Promise<unknown> {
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

      const { success } = await sendToNativeApp(download, item.pageUrl || '');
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

  // Any pending download left over from a previous service worker lifetime lost its
  // native port, so fall back to the browser instead of losing the download.
  await ensurePendingDownloadsLoaded();
  if (pendingNativeDownloads.size > 0) {
    console.log(`Recovering ${pendingNativeDownloads.size} unresolved download(s) in browser`);
    await resumeAllPendingDownloads('extension startup');
  }

  console.log('Velox Downloader initialized');
}

init().catch(console.error);
