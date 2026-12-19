// Velox Downloader V2 - Content Script
// Media detection: scans DOM for video/audio/m3u8/mpd/direct media links

import { detectAllMedia } from './media-detector';
import type { DetectedMedia } from './media-detector';

console.log('[Velox] Content script loaded');

// --- Deduplication ---
const seenUrls = new Set<string>();
const MAX_SEEN_URLS = 2000;

// --- Throttled + idle scan scheduling ---
// Full DOM scans (all links, inline scripts, media elements) are expensive on
// dynamic pages. Throttle to one scan per MIN_SCAN_INTERVAL_MS instead of
// debouncing on every mutation (which could run constantly), and perform the
// scan during idle time so it does not compete with page rendering.
const MIN_SCAN_INTERVAL_MS = 2500;
let lastScanAt = 0;
let scanScheduled = false;
let scanTimer: ReturnType<typeof setTimeout> | null = null;

type IdleWindow = Window & {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
};

function scheduleScan(delayMs?: number) {
  if (scanScheduled) return;
  scanScheduled = true;

  const sinceLast = Date.now() - lastScanAt;
  const wait = delayMs !== undefined
    ? delayMs
    : Math.max(250, MIN_SCAN_INTERVAL_MS - sinceLast);

  scanTimer = setTimeout(() => {
    scanTimer = null;
    if (document.hidden) {
      scanScheduled = false;
      return;
    }
    const finish = () => {
      scanScheduled = false;
      lastScanAt = Date.now();
      sendDetected(detectAllMedia());
    };
    const w = window as IdleWindow;
    if (typeof w.requestIdleCallback === 'function') {
      w.requestIdleCallback(finish, { timeout: 2000 });
    } else {
      setTimeout(finish, 0);
    }
  }, wait);
}

// --- Send to background ---
function sendDetected(media: DetectedMedia[]) {
  if (media.length === 0) return;

  const newItems = media.filter(m => {
    if (seenUrls.has(m.url)) return false;
    seenUrls.add(m.url);
    if (seenUrls.size > MAX_SEEN_URLS) {
      const oldest = seenUrls.values().next().value;
      if (oldest !== undefined) seenUrls.delete(oldest);
    }
    return true;
  });

  if (newItems.length === 0) return;

  browser.runtime.sendMessage({
    type: 'media_detected',
    payload: {
      media: newItems,
      pageUrl: window.location.href,
      pageTitle: document.title,
    },
  }).catch(() => {
    // Background might be unavailable (popup closed, etc.) — ignore
  });
}

// --- Initial scan (after page settles) ---
// Delay to let dynamic players initialize
setTimeout(() => scheduleScan(0), 1500);

// --- MutationObserver for dynamic content ---
const observer = new MutationObserver(() => {
  scheduleScan();
});

observer.observe(document.body || document.documentElement, {
  childList: true,
  subtree: true,
  attributes: false,
});

// --- History API hook for SPA navigation ---
let lastUrl = window.location.href;
const originalPushState = history.pushState;
const originalReplaceState = history.replaceState;

function patchHistory(method: typeof history.pushState) {
  return function (this: typeof history, ...args: Parameters<typeof history.pushState>) {
    const prev = lastUrl;
    method.apply(this, args);
    lastUrl = window.location.href;
    if (lastUrl !== prev) {
      seenUrls.clear();
      lastScanAt = 0;
      scheduleScan(800);
    }
  };
}

history.pushState = patchHistory(history.pushState) as typeof history.pushState;
history.replaceState = patchHistory(history.replaceState) as typeof history.replaceState;

window.addEventListener('popstate', () => {
  const prev = lastUrl;
  lastUrl = window.location.href;
  if (lastUrl !== prev) {
    seenUrls.clear();
    lastScanAt = 0;
    scheduleScan(800);
  }
});
