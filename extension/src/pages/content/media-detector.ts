/**
 * Velox Downloader V2 - Media Detector
 * Scans the DOM for video, audio, HLS, DASH, and direct media URLs.
 * Runs on page load and via MutationObserver for dynamic content.
 */

// Media extensions for direct link detection
const MEDIA_EXTENSIONS = new Set([
  '.mp4', '.webm', '.avi', '.mkv', '.mov', '.flv', '.wmv',
  '.mp3', '.flac', '.wav', '.aac', '.ogg', '.opus', '.m4a', '.m4v', '.3gp',
]);

const STREAM_MIMES = new Set([
  'application/x-mpegurl',
  'application/vnd.apple.mpegurl',
  'application/dash+xml',
]);

export interface DetectedMedia {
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

const VIDEO_EXTS = new Set(['mp4', 'webm', 'avi', 'mkv', 'mov', 'flv', 'wmv', 'm4v', '3gp']);
const AUDIO_EXTS = new Set(['mp3', 'flac', 'wav', 'aac', 'ogg', 'opus', 'm4a']);

/** Get extension from URL path (lowercase, no query/hash). */
function getUrlExtension(url: string): string | null {
  // Avoid allocating a URL object on every anchor in the page
  const clean = url.split(/[?#]/, 1)[0];
  const slash = clean.lastIndexOf('/');
  const dot = clean.lastIndexOf('.');
  if (dot <= slash + 1 || dot === clean.length - 1) return null;
  const ext = clean.slice(dot + 1).toLowerCase();
  return /^[a-z0-9]+$/.test(ext) ? ext : null;
}

/** Guess media type from extension. */
function extToMediaType(ext: string): 'video' | 'audio' | 'unknown' {
  if (VIDEO_EXTS.has(ext)) return 'video';
  if (AUDIO_EXTS.has(ext)) return 'audio';
  return 'unknown';
}

/**
 * Resolve a relative URL against the current page base.
 */
function resolveUrl(raw: string): string | null {
  try {
    return new URL(raw, window.location.href).href;
  } catch {
    return null;
  }
}

/**
 * Scan `<video>` and `<audio>` elements for sources (direct or HLS/DASH).
 */
function scanMediaElements(): DetectedMedia[] {
  const found: DetectedMedia[] = [];
  const pageUrl = window.location.href;
  const pageTitle = document.title;

  const elements = document.querySelectorAll<HTMLMediaElement>('video, audio');
  for (const el of elements) {
    const tag = el.tagName.toLowerCase();
    const type = tag === 'video' ? 'video' as const : 'audio' as const;
    // Use intrinsic video dimensions instead of getBoundingClientRect():
    // reading layout metrics here would force a synchronous reflow on every scan.
    const videoEl = tag === 'video' ? (el as HTMLVideoElement) : null;
    const size = videoEl && videoEl.videoWidth > 0
      ? { width: videoEl.videoWidth, height: videoEl.videoHeight }
      : undefined;

    // Check direct src attribute
    if (el.src && el.src.startsWith('http')) {
      found.push({
        url: el.src,
        type,
        pageUrl,
        pageTitle,
        size,
        duration: el.duration && isFinite(el.duration) ? el.duration : undefined,
        thumbnail: tag === 'video' ? extractPoster(el as HTMLVideoElement) : undefined,
      });
    }

    // Check <source> children
    const sources = el.querySelectorAll('source');
    for (const src of sources) {
      const srcUrl = src.src || src.getAttribute('src') || '';
      if (!srcUrl || !srcUrl.startsWith('http')) continue;
      const mime = src.type?.toLowerCase() || '';

      if (STREAM_MIMES.has(mime)) {
        // HLS or DASH stream
        found.push({
          url: srcUrl,
          type: mime.includes('dash') ? 'dash' : 'hls',
          mimeType: mime,
          pageUrl,
          pageTitle,
        });
      } else {
        found.push({
          url: srcUrl,
          type,
          mimeType: mime || undefined,
          filename: srcUrl.split('/').pop()?.split('?')[0],
          pageUrl,
          pageTitle,
          duration: el.duration && isFinite(el.duration) ? el.duration : undefined,
        });
      }
    }
  }

  return found;
}

/**
 * Scan `<a>` tags whose href points to a media file directly.
 */
function scanDirectLinks(): DetectedMedia[] {
  const found: DetectedMedia[] = [];
  const pageUrl = window.location.href;
  const pageTitle = document.title;

  const links = document.querySelectorAll<HTMLAnchorElement>('a[href]');
  const seen = new Set<string>();

  for (const link of links) {
    const href = link.href;
    if (!href || !href.startsWith('http')) continue;
    if (seen.has(href)) continue;
    seen.add(href);

    const ext = getUrlExtension(href);
    if (ext && MEDIA_EXTENSIONS.has('.' + ext)) {
      found.push({
        url: href,
        type: extToMediaType(ext),
        filename: href.split('/').pop()?.split('?')[0] || undefined,
        pageUrl,
        pageTitle,
      });
    }
  }

  return found;
}

/**
 * Scan for HLS/DASH manifest URLs in `<link>` tags and data attributes.
 */
function scanStreamLinks(): DetectedMedia[] {
  const found: DetectedMedia[] = [];
  const pageUrl = window.location.href;
  const pageTitle = document.title;

  // <link> tags with streaming types
  const links = document.querySelectorAll<HTMLLinkElement>(
    'link[type="application/x-mpegurl"], ' +
    'link[type="application/vnd.apple.mpegurl"], ' +
    'link[type="application/dash+xml"]'
  );
  for (const link of links) {
    const href = link.href;
    if (href && href.startsWith('http')) {
      const mime = link.type?.toLowerCase() || '';
      found.push({
        url: href,
        type: mime.includes('dash') ? 'dash' : 'hls',
        mimeType: link.type || undefined,
        pageUrl,
        pageTitle,
      });
    }
  }

  // Check <video> and <audio> data-res and similar attributes
  const mediaEls = document.querySelectorAll<HTMLElement>('[data-res*=".m3u8"], [data-res*=".mpd"], [data-url*=".m3u8"], [data-url*=".mpd"]');
  for (const el of mediaEls) {
    for (const attr of ['data-res', 'data-url', 'data-src']) {
      const val = el.getAttribute(attr);
      if (val && (val.includes('.m3u8') || val.includes('.mpd'))) {
        const resolved = resolveUrl(val);
        if (resolved) {
          found.push({
            url: resolved,
            type: val.includes('.mpd') ? 'dash' : 'hls',
            pageUrl,
            pageTitle,
          });
        }
      }
    }
  }

  // Scan inline scripts for .m3u8/.mpd URLs
  const scripts = document.querySelectorAll<HTMLScriptElement>('script:not([src])');
  // Cap the total amount of script text scanned per pass so pages with huge
  // inline JSON/state blobs (Next.js, Nuxt, etc.) don't stall the scan.
  const MAX_SCRIPT_SCAN_CHARS = 512 * 1024;
  let scannedChars = 0;
  for (const script of scripts) {
    if (scannedChars >= MAX_SCRIPT_SCAN_CHARS) break;
    const text = script.textContent || '';
    scannedChars += text.length;
    // Cheap substring check before running the regex
    if (!text.includes('.m3u8') && !text.includes('.mpd')) continue;
    const streamRegex = /https?:\/\/[^\s"']+\.(m3u8|mpd)[^\s"']*/gi;
    let match;
    while ((match = streamRegex.exec(text)) !== null) {
      const url = match[0].replace(/["'\\]/g, '').trim();
      const ext = match[1].toLowerCase();
      const resolved = resolveUrl(url);
      if (resolved && resolved.startsWith('http')) {
        found.push({
          url: resolved,
          type: ext === 'mpd' ? 'dash' : 'hls',
          pageUrl,
          pageTitle,
        });
      }
    }
  }

  return found;
}

/** Extract poster from a <video> element. */
function extractPoster(video: HTMLVideoElement): string | undefined {
  const poster = video.poster || video.getAttribute('data-poster') || '';
  return poster.startsWith('http') ? poster : undefined;
}

/** Merge all scan results, deduplicate by URL. */
export function detectAllMedia(): DetectedMedia[] {
  const seen = new Set<string>();
  const all = [
    ...scanMediaElements(),
    ...scanDirectLinks(),
    ...scanStreamLinks(),
  ];
  return all.filter(m => {
    if (seen.has(m.url)) return false;
    seen.add(m.url);
    return true;
  });
}
