// Velox Downloader V2 - Content Script
// Media detection: scans DOM for video/audio/m3u8/mpd/direct media links

import { detectAllMedia } from './media-detector';
import type { DetectedMedia } from './media-detector';

console.log('[Velox] Content script loaded');

// --- Deduplication ---
const seenUrls = new Set<string>();

// --- Debounce ---
let scanTimer: ReturnType<typeof setTimeout> | null = null;
const SCAN_DEBOUNCE_MS = 800;

function scheduleScan() {
  if (scanTimer) clearTimeout(scanTimer);
  scanTimer = setTimeout(() => {
    scanTimer = null;
    runDetection();
  }, SCAN_DEBOUNCE_MS);
}

// --- Send to background ---
function sendDetected(media: DetectedMedia[]) {
  if (media.length === 0) return;

  const newItems = media.filter(m => {
    if (seenUrls.has(m.url)) return false;
    seenUrls.add(m.url);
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

// --- Run detection ---
function runDetection() {
  const all = detectAllMedia();
  sendDetected(all);
}

// --- Initial scan (after page settles) ---
// Delay to let dynamic players initialize
setTimeout(runDetection, 1500);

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
      setTimeout(runDetection, 1000);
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
    setTimeout(runDetection, 1000);
  }
});
