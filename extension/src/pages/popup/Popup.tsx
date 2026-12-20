import React, { useState, useEffect, useCallback } from 'react';
import logo from '@assets/img/logo.png';
import { useI18n } from '@src/useI18n';

// Design System — matches Velox desktop app (DESIGN.md)
const C = {
  primary:    '#00E5FF',
  purple:     '#7C3AED',
  green:      '#00FF88',
  bg:         '#030304',
  surface:    '#0D0E12',
  card:       '#08090C',
  border:     'rgba(255,255,255,0.05)',
  borderGlow: 'rgba(0,229,255,0.2)',
  text:       '#F4F5F6',
  textSecondary: '#E2E8F0',
  textMuted:  '#8A94A6',
  danger:     '#FF334B',
  warning:    '#FFBB00',
};

// Inline SVG icons (no emoji/glyph icons)
function MediaTypeIcon({ type }: { type: DetectedMediaItem['type'] }) {
  const color = type === 'audio' ? C.purple : (type === 'hls' || type === 'dash') ? C.green : C.primary;
  const common = { width: 16, height: 16, viewBox: '0 0 24 24', fill: 'none', stroke: color, strokeWidth: 2, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
  let glyph
  if (type === 'video') {
    glyph = <><rect x="2" y="4" width="20" height="16" rx="2" /><polygon points="10 9 15 12 10 15 10 9" /></>
  } else if (type === 'audio') {
    glyph = <><path d="M9 18V5l12-2v13" /><circle cx="6" cy="18" r="3" /><circle cx="18" cy="16" r="3" /></>
  } else if (type === 'hls' || type === 'dash') {
    glyph = <><rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /></>
  } else {
    glyph = <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" /></>
  }
  return (
    <span style={{ width: 30, height: 30, borderRadius: 9, backgroundColor: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.05)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
      <svg {...common}>{glyph}</svg>
    </span>
  );
}

const IconRefresh = ({ size = 14, spin = false }: { size?: number; spin?: boolean }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={spin ? { animation: 'spin 1.2s linear infinite' } : undefined}>
    <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" /><path d="M8 16H3v5" />
  </svg>
);
const IconCheck = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
);
const IconX = ({ size = 13 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
);
const IconPlus = ({ size = 14 }: { size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M12 5v14M5 12h14" /></svg>
);
const IconSearchMedia = () => (
  <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke={C.textMuted} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 8, opacity: 0.7 }}>
    <rect x="2" y="3" width="20" height="14" rx="2" /><path d="M8 21h8M12 17v4" /><path d="m10 7 4 2.5L10 12V7z" />
  </svg>
);

// Types
interface VeloxConfig {
  enabled: boolean;
  globalPause: boolean;
  blockedDomains: string[];
  allowedDomains: string[];
  domainPause: Record<string, boolean>;
  captureAll: boolean;
}

interface StatsData {
  today: number;
  total: number;
  domains: string[];
}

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

// Loading state
function LoadingState({ label }: { label: string }) {
  return (
    <div style={S.loadingRoot}>
      <style>{animStyles}</style>
      <div style={{ textAlign: 'center' }}>
        <div style={{ ...S.logoGlow, margin: '0 auto 16px', animation: 'spin 1.2s linear infinite' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
          </svg>
        </div>
        <div style={{ color: C.textSecondary, fontSize: 12, fontWeight: 500 }}>{label}</div>
      </div>
    </div>
  );
}

// Main Component
export default function Popup() {
  const { lang, t, setLang } = useI18n();
  const [config, setConfig] = useState<VeloxConfig | null>(null);
  const [stats, setStats]   = useState<StatsData | null>(null);
  const [domain, setDomain] = useState('');
  const [loading, setLoading] = useState(true);
  const [view, setView]     = useState<'main' | 'blocked' | 'media'>('main');
  const [blockedInput, setBlockedInput] = useState('');
  const [media, setMedia] = useState<DetectedMediaItem[]>([]);
  const [downloading, setDownloading] = useState<Set<number>>(new Set());

  useEffect(() => {
    loadData();
    browser.tabs?.query({ active: true, currentWindow: true })
      .then(tabs => {
        if (tabs[0]?.url) {
          try { setDomain(new URL(tabs[0].url).hostname.replace(/^www\./, '')); }
          catch { setDomain(''); }
        }
      })
      .catch(() => setDomain(''));
  }, []);

  // Refresh media when switching to media view
  useEffect(() => {
    if (view === 'media') loadMedia();
  }, [view]);

  async function loadData() {
    try {
      const [cfg, st] = await Promise.all([
        browser.runtime.sendMessage({ type: 'get_config' }),
        browser.runtime.sendMessage({ type: 'get_stats' }),
      ]);
      if (cfg?.success && cfg.config) setConfig(cfg.config);
      if (st?.success  && st.stats)  setStats(st.stats);
    } catch (e) {
      console.error('Popup load error:', e);
    } finally {
      setLoading(false);
    }
  }

  async function loadMedia() {
    try {
      const res = await browser.runtime.sendMessage({ type: 'get_detected_media' });
      if (res?.success && Array.isArray(res.media)) setMedia(res.media);
    } catch { /* ignore */ }
  }

  async function handleDownloadMedia(idx: number, item: DetectedMediaItem) {
    setDownloading(prev => new Set(prev).add(idx));
    try {
      await browser.runtime.sendMessage({
        type: 'download_media',
        payload: { url: item.url, filename: item.filename, pageUrl: item.pageUrl },
      });
    } catch { /* ignore */ }
    // Keep idx in downloading set for 2s to show feedback
    setTimeout(() => {
      setDownloading(prev => { const n = new Set(prev); n.delete(idx); return n; });
    }, 2000);
  }

  const updateConfig = useCallback(async (updates: Partial<VeloxConfig>) => {
    if (!config) return;
    const next = { ...config, ...updates };
    await browser.runtime.sendMessage({ type: 'set_config', payload: next });
    setConfig(next);
  }, [config]);

  const isDomainBlocked = config?.blockedDomains.includes(domain) ?? false;

  const toggleSiteBlock = useCallback(async () => {
    if (!config || !domain) return;
    const next = isDomainBlocked
      ? config.blockedDomains.filter(d => d !== domain)
      : [...config.blockedDomains, domain];
    await updateConfig({ blockedDomains: next });
  }, [config, domain, isDomainBlocked, updateConfig]);

  const addBlocked = useCallback(async () => {
    const d = blockedInput.trim().toLowerCase().replace(/^www\./, '');
    if (!d || !config || config.blockedDomains.includes(d)) return;
    await updateConfig({ blockedDomains: [...config.blockedDomains, d] });
    setBlockedInput('');
  }, [blockedInput, config, updateConfig]);

  const removeBlocked = useCallback(async (d: string) => {
    if (!config) return;
    await updateConfig({ blockedDomains: config.blockedDomains.filter(x => x !== d) });
  }, [config, updateConfig]);

  if (loading || !config) return <LoadingState label={t('popup.connecting')} />;

  // Media View
  if (view === 'media') {
    return (
      <div style={S.root}>
        <style>{animStyles}</style>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
          <button type="button" onClick={() => setView('main')} style={S.backBtn} className="vx-btn" title={t('common.back')} aria-label={t('common.back')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 5l-7 7 7 7"/>
            </svg>
          </button>
          <div>
            <div style={{ color: C.text, fontSize: 14, fontWeight: 700, letterSpacing: -0.2 }}>{t('popup.mediaDetected')}</div>
            <div style={{ color: C.textMuted, fontSize: 11, marginTop: 1 }}>
              {media.length === 1 ? t('popup.mediaFoundOne') : t('popup.mediaFoundMany', { count: media.length })}
            </div>
          </div>
        </div>

        {/* Refresh button */}
        <button
          type="button"
          onClick={loadMedia}
          className="vx-btn"
          style={{
            ...S.actionBtn, marginBottom: 10,
            borderColor: C.borderGlow, color: C.primary, fontSize: 11,
            backgroundColor: 'rgba(0,229,255,0.06)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
          }}
        >
          <IconRefresh size={13} /> {t('popup.scanAgain')}
        </button>

        {/* Media list */}
        <div style={{ flex: 1, overflowY: 'auto', maxHeight: 260 }}>
          {media.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '32px 0', color: C.textMuted, fontSize: 12 }}>
              <IconSearchMedia />
              <div>{t('popup.noMedia')}</div>
              <div style={{ fontSize: 11, marginTop: 4, color: C.textMuted }}>
                {t('popup.noMediaHint')}
              </div>
            </div>
          ) : media.map((item, i) => (
            <div key={i} style={{
              ...S.card,
              padding: '10px 12px',
              marginBottom: 6,
              animation: `fadeUp 0.2s ease-out ${i * 0.03}s both`,
              opacity: downloading.has(i) ? 0.5 : 1,
              transition: 'opacity 0.2s',
            }}>
              <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
                <MediaTypeIcon type={item.type} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{
                    fontSize: 12, fontWeight: 600, color: C.text,
                    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  }}>
                    {item.filename || item.url.split('/').pop()?.split('?')[0] || t('popup.fallbackName')}
                  </div>
                  <div style={{ fontSize: 10, color: C.textMuted, marginTop: 2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.type.toUpperCase()}{item.mimeType ? ` · ${item.mimeType}` : ''}{item.size?.width ? ` · ${item.size.width}x${item.size.height}` : ''}
                  </div>
                  <div style={{ fontSize: 10, color: C.textMuted, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {item.url.length > 60 ? item.url.slice(0, 58) + '…' : item.url}
                  </div>
                </div>
                <button
                  type="button"
                  className="vx-btn"
                  onClick={() => handleDownloadMedia(i, item)}
                  disabled={downloading.has(i)}
                  style={{
                    flexShrink: 0,
                    borderRadius: 8, border: 'none', cursor: 'pointer',
                    fontWeight: 700, fontSize: 11,
                    padding: '7px 12px',
                    background: downloading.has(i)
                      ? 'rgba(0,255,136,0.15)'
                      : C.primary,
                    color: downloading.has(i) ? C.green : C.bg,
                    transition: 'all 0.15s',
                    fontFamily: 'inherit',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >
                  {downloading.has(i) ? <IconCheck /> : t('common.download')}
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Blocked Domains View
  if (view === 'blocked') {
    return (
      <div style={S.root}>
        <style>{animStyles}</style>

        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <button type="button" onClick={() => setView('main')} style={S.backBtn} className="vx-btn" title={t('common.back')} aria-label={t('common.back')}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <path d="M19 12H5M12 5l-7 7 7 7"/>
            </svg>
          </button>
          <div>
            <div style={{ color: C.text, fontSize: 14, fontWeight: 700, letterSpacing: -0.2 }}>{t('popup.blockedSites')}</div>
            <div style={{ color: C.textMuted, fontSize: 11, marginTop: 1 }}>{t('popup.blockedSitesDesc')}</div>
          </div>
        </div>

        {/* Add input */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 12 }}>
          <input
            style={S.input}
            aria-label={t('popup.domainPlaceholder')}
            placeholder={t('popup.domainPlaceholder')}
            value={blockedInput}
            onChange={e => setBlockedInput(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') addBlocked(); }}
          />
          <button
            type="button"
            style={S.addBtn}
            className="vx-btn"
            onClick={addBlocked}
            title={t('common.add')}
            aria-label={t('common.add')}
          ><IconPlus /></button>
        </div>

        {/* List */}
        <div style={{ flex: 1, overflowY: 'auto', maxHeight: 220 }}>
          {config.blockedDomains.length === 0 ? (
            <div style={{ textAlign: 'center', padding: '28px 0', color: C.textMuted, fontSize: 12 }}>
              {t('popup.noBlockedDomains')}
            </div>
          ) : config.blockedDomains.map((d, i) => (
            <div key={d} style={{ ...S.domainItem, animation: `fadeUp 0.2s ease-out ${i * 0.03}s both` }}>
              <span style={{ fontSize: 12, fontFamily: "'JetBrains Mono', 'Courier New', monospace", color: C.textSecondary }}>{d}</span>
              <button
                type="button"
                onClick={() => removeBlocked(d)}
                style={S.removeBtn}
                className="vx-btn"
                title={t('common.delete')}
                aria-label={`${t('common.delete')} ${d}`}
              ><IconX size={14} /></button>
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Main View
  const isActive = config.enabled && !config.globalPause;

  return (
    <div style={S.root}>
      <style>{animStyles}</style>

      {/* Header */}
      <header style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ position: 'relative', flexShrink: 0 }}>
            <div style={S.logoGlow}>
              <img src={logo} style={{ width: 20, height: 20 }} alt="V" />
            </div>
            <div style={{
              position: 'absolute', bottom: -1, right: -1,
              width: 9, height: 9, borderRadius: '50%',
              backgroundColor: isActive ? C.green : (config.globalPause ? C.warning : C.textMuted),
              border: `2px solid ${C.bg}`,
              boxShadow: isActive ? `0 0 8px ${C.green}` : 'none',
              transition: 'all 0.3s',
            }} />
          </div>
          <div>
            <div style={{ fontSize: 15, fontWeight: 800, color: C.text, letterSpacing: -0.3, lineHeight: 1.1 }}>Velox</div>
            <div style={{ fontSize: 8, fontWeight: 700, color: C.primary, letterSpacing: 1.5, textTransform: 'uppercase' }}>Downloader</div>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            type="button"
            className="vx-btn"
            onClick={() => setLang(lang === 'es' ? 'en' : 'es')}
            title={t('popup.language')}
            aria-label={t('popup.language')}
            style={S.headerBtn}
          >
            {lang.toUpperCase()}
          </button>
          <button
            type="button"
            className="vx-btn"
            onClick={() => browser.runtime.openOptionsPage()}
            title={t('popup.settings')}
            aria-label={t('popup.settings')}
            style={S.headerBtn}
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>
            </svg>
          </button>
          <StatusChip enabled={config.enabled} paused={config.globalPause} t={t} />
        </div>
      </header>

      {/* Stats row */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 12 }}>
        <StatCard value={stats?.today || 0} label={t('common.today')} accent={C.primary} />
        <StatCard value={stats?.total || 0} label={t('common.total')} accent={C.purple} />
      </div>

      {/* Global Capture Toggle */}
      <button
        type="button"
        className="vx-toggle"
        onClick={() => updateConfig({ enabled: !config.enabled })}
        style={{
          ...S.toggleCard,
          borderColor: config.enabled ? C.borderGlow : C.border,
          background: config.enabled
            ? `linear-gradient(135deg, rgba(0,229,255,0.06) 0%, ${C.card} 100%)`
            : C.card,
          animation: 'fadeUp 0.25s ease-out',
        }}
        role="switch"
        aria-checked={config.enabled}
        aria-label={t('popup.globalCapture')}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 700, color: C.text }}>{t('popup.globalCapture')}</div>
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 2 }}>
            {config.enabled ? t('popup.globalCaptureActive') : t('popup.globalCaptureInactive')}
          </div>
        </div>
        <Toggle active={config.enabled} color={C.primary} />
      </button>

      {/* Pause toggle */}
      <button
        type="button"
        className="vx-toggle"
        onClick={() => updateConfig({ globalPause: !config.globalPause })}
        style={{
          ...S.toggleCard,
          borderColor: config.globalPause ? 'rgba(255,51,75,0.3)' : C.border,
          background: config.globalPause ? 'rgba(255,51,75,0.06)' : C.card,
          animation: 'fadeUp 0.28s ease-out',
        }}
        role="switch"
        aria-checked={config.globalPause}
        aria-label={t('popup.pauseActive')}
      >
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 12, fontWeight: 600, color: config.globalPause ? C.danger : C.text }}>
            {config.globalPause ? t('popup.pauseActive') : t('popup.captureInProgress')}
          </div>
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 1 }}>
            {config.globalPause ? t('popup.pauseActiveDesc') : t('popup.pauseInactiveDesc')}
          </div>
        </div>
        <Toggle active={config.globalPause} color={C.danger} />
      </button>

      {/* Current site section */}
      {domain && (
        <div style={{ marginBottom: 12, animation: 'fadeUp 0.32s ease-out' }}>
          <div style={{ fontSize: 10, fontWeight: 700, color: C.textMuted, textTransform: 'uppercase', letterSpacing: 1.2, marginBottom: 6, paddingLeft: 2 }}>
            {t('popup.currentSite')}
          </div>
          <div style={{ ...S.card, padding: '12px 14px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <div style={S.domainIcon}>
                  <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={isDomainBlocked ? C.danger : C.primary} strokeWidth="2" strokeLinecap="round">
                    <circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/>
                  </svg>
                </div>
                <span style={{
                  fontSize: 11, fontFamily: "'JetBrains Mono', 'Courier New', monospace",
                  color: isDomainBlocked ? C.danger : C.primary, fontWeight: 500,
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}>
                  {domain}
                </span>
              </div>
              {isDomainBlocked && (
                <span style={S.blockedBadge}>{t('popup.blockedBadge')}</span>
              )}
            </div>
            <button
              onClick={toggleSiteBlock}
              style={{
                ...S.actionBtn,
                borderColor: isDomainBlocked ? C.borderGlow : 'rgba(255,51,75,0.3)',
                backgroundColor: isDomainBlocked ? 'rgba(0,229,255,0.08)' : 'rgba(255,51,75,0.08)',
                color: isDomainBlocked ? C.primary : C.danger,
              }}
            >
              {isDomainBlocked ? t('popup.reactivateSite') : t('popup.disableSite')}
            </button>
          </div>
        </div>
      )}

      <div style={{ flex: 1 }} />

      {/* Footer */}
      <footer style={{ borderTop: `1px solid ${C.border}`, paddingTop: 10, display: 'flex', gap: 6 }}>
        <button
          type="button"
          onClick={() => setView('media')}
          className="vx-footer-btn vx-footer-btn-primary"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 5 }}>
            <polygon points="23 7 16 12 23 17 23 7"/><rect x="1" y="5" width="15" height="14" rx="2" ry="2"/>
          </svg>
          {t('popup.mediaTab', { count: media.length })}
        </button>
        <button
          type="button"
          onClick={() => setView('blocked')}
          className="vx-footer-btn"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" style={{ marginRight: 5 }}>
            <circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/>
          </svg>
          {t('popup.blockedTab', { count: config.blockedDomains.length })}
        </button>
      </footer>
    </div>
  );
}

// Sub-components

function StatusChip({ enabled, paused, t }: { enabled: boolean; paused: boolean; t: (key: string) => string }) {
  const label = !enabled ? t('popup.statusInactive') : paused ? t('popup.statusPaused') : t('popup.statusActive');
  const color  = !enabled ? C.textMuted : paused ? C.warning : C.green;
  const bg     = !enabled ? 'rgba(255,255,255,0.04)' : paused ? 'rgba(245,166,35,0.12)' : 'rgba(0,255,136,0.12)';
  const border = !enabled ? 'rgba(255,255,255,0.06)' : paused ? 'rgba(245,166,35,0.25)' : 'rgba(0,255,136,0.25)';
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 5, padding: '4px 10px', borderRadius: 20,
      backgroundColor: bg, border: `1px solid ${border}`, flexShrink: 0,
    }}>
      <div style={{
        width: 6, height: 6, borderRadius: '50%', backgroundColor: color,
        boxShadow: enabled && !paused ? `0 0 6px ${color}` : 'none',
        transition: 'all 0.3s',
      }} />
      <span style={{ fontSize: 10, fontWeight: 700, color, letterSpacing: 0.8 }}>{label}</span>
    </div>
  );
}

function StatCard({ value, label, accent }: { value: number; label: string; accent: string }) {
  return (
    <div style={S.statCard}>
      <div style={{
        fontSize: 26, fontWeight: 800, color: accent, lineHeight: 1,
        fontFamily: "'JetBrains Mono', 'Courier New', monospace",
      }}>
        {value}
      </div>
      <div style={{
        fontSize: 10, fontWeight: 700, color: C.textMuted, marginTop: 2,
        textTransform: 'uppercase', letterSpacing: 1,
      }}>{label}</div>
    </div>
  );
}

function Toggle({ active, color }: { active: boolean; color: string }) {
  return (
    <div style={{
      width: 38, height: 20, borderRadius: 10, padding: 2,
      backgroundColor: active ? color : 'rgba(255,255,255,0.08)',
      transition: 'all 0.25s', display: 'flex', alignItems: 'center',
      boxShadow: active ? `0 0 10px ${color}60` : 'none',
      flexShrink: 0,
    }}>
      <div style={{
        width: 16, height: 16, borderRadius: '50%', backgroundColor: 'white',
        transform: active ? 'translateX(18px)' : 'translateX(0)',
        transition: 'transform 0.25s cubic-bezier(0.4,0,0.2,1)',
        boxShadow: '0 1px 4px rgba(0,0,0,0.35)',
      }} />
    </div>
  );
}

// Styles
const S: Record<string, React.CSSProperties> = {
  root: {
    backgroundColor: C.bg,
    width: 320,
    minHeight: 320,
    padding: '14px 14px 12px',
    display: 'flex',
    flexDirection: 'column',
    color: C.text,
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', system-ui, sans-serif",
    userSelect: 'none',
  },
  loadingRoot: {
    backgroundColor: C.bg,
    width: 320,
    height: 280,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: "-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', system-ui, sans-serif",
    userSelect: 'none',
  },
  card: {
    backgroundColor: C.card,
    borderRadius: 14,
    border: `1px solid ${C.border}`,
  },
  toggleCard: {
    ...{
      backgroundColor: C.card,
      borderRadius: 14,
      border: `1px solid ${C.border}`,
    },
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '12px 14px', marginBottom: 8, cursor: 'pointer',
    transition: 'all 0.25s',
  },
  statCard: {
    backgroundColor: C.card,
    borderRadius: 14,
    border: `1px solid ${C.border}`,
    padding: '14px 10px',
    textAlign: 'center',
    transition: 'all 0.2s',
  },
  logoGlow: {
    width: 36, height: 36, borderRadius: 11,
    background: `linear-gradient(135deg, ${C.primary} 0%, ${C.purple} 100%)`,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    boxShadow: `0 0 14px rgba(0,229,255,0.3)`,
  },
  domainIcon: {
    width: 28, height: 28, borderRadius: 9,
    backgroundColor: 'rgba(0,229,255,0.08)',
    border: `1px solid ${C.borderGlow}`,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    flexShrink: 0,
  },
  input: {
    flex: 1, padding: '9px 12px', borderRadius: 10, fontSize: 12,
    backgroundColor: C.bg, border: `1px solid rgba(255,255,255,0.08)`,
    color: C.text, outline: 'none',
    fontFamily: "'JetBrains Mono', 'Courier New', monospace",
    transition: 'border-color 0.2s, box-shadow 0.2s',
  },
  addBtn: {
    borderRadius: 10, border: 'none', cursor: 'pointer',
    fontWeight: 700, fontSize: 16, padding: '0 12px',
    background: C.primary,
    color: C.bg, transition: 'all 0.15s',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
  },
  backBtn: {
    background: 'none', border: `1px solid rgba(255,255,255,0.08)`, borderRadius: 10,
    color: C.textMuted, cursor: 'pointer', padding: '6px 8px',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    transition: 'all 0.15s',
  },
  actionBtn: {
    width: '100%', padding: '9px 0', borderRadius: 10, border: '1px solid',
    fontWeight: 600, fontSize: 11, cursor: 'pointer',
    transition: 'all 0.2s', fontFamily: 'inherit',
  },
  domainItem: {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    padding: '9px 12px', borderRadius: 10,
    backgroundColor: C.card,
    border: `1px solid ${C.border}`,
    marginBottom: 6, transition: 'all 0.15s',
  },
  removeBtn: {
    background: 'none', border: 'none', color: C.danger, cursor: 'pointer',
    fontSize: 18, lineHeight: 1, padding: '2px 6px', opacity: 0.7,
    transition: 'opacity 0.15s', borderRadius: 6,
  },
  blockedBadge: {
    fontSize: 9, fontWeight: 700, color: C.danger,
    backgroundColor: 'rgba(255,51,75,0.12)',
    border: '1px solid rgba(255,51,75,0.25)',
    padding: '2px 7px', borderRadius: 20, letterSpacing: 0.5,
    flexShrink: 0,
  },
  headerBtn: {
    background: 'transparent', border: `1px solid ${C.border}`, borderRadius: 8,
    color: C.textSecondary, cursor: 'pointer', width: 28, height: 28,
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    fontSize: 10, fontWeight: 700, letterSpacing: 0.5, fontFamily: 'inherit',
    padding: 0, transition: 'all 0.15s', flexShrink: 0,
  },
};

const animStyles = `
@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }
@keyframes fadeUp { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
* { box-sizing: border-box; }
button { font-family: inherit; }
::-webkit-scrollbar { width: 4px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: rgba(255,255,255,0.08); border-radius: 4px; }
::-webkit-scrollbar-thumb:hover { background: ${C.primary}; }
input:focus { border-color: ${C.primary} !important; box-shadow: 0 0 0 2px rgba(0,229,255,0.15); }
input:focus-visible, .vx-btn:focus-visible, .vx-toggle:focus-visible {
  outline: 2px solid ${C.primary};
  outline-offset: 2px;
}
.vx-btn { transition: transform 0.15s ease, background-color 0.18s ease, border-color 0.18s ease, color 0.18s ease, opacity 0.18s ease; }
.vx-btn:hover { border-color: rgba(0,229,255,0.3); color: ${C.text}; }
.vx-btn:active { transform: scale(0.96); }
.vx-btn:disabled { opacity: 0.6; cursor: default; }
.vx-toggle {
  width: 100%;
  text-align: left;
  font-family: inherit;
  color: inherit;
}
.vx-toggle:hover { border-color: rgba(0,229,255,0.28) !important; transform: translateY(-1px); }
.vx-toggle:active { transform: scale(0.995); }
.vx-footer-btn {
  background: transparent; border: 0; cursor: pointer;
  color: ${C.textSecondary}; font-size: 11px; display: flex;
  align-items: center; justify-content: center;
  border-radius: 8px; padding: 9px 0; transition: background-color 0.18s ease, color 0.18s ease;
  font-family: inherit; font-weight: 500; flex: 1;
}
.vx-footer-btn:hover { background: rgba(255,255,255,0.05); color: ${C.text}; }
.vx-footer-btn-primary:hover { background: rgba(0,229,255,0.06); color: ${C.primary}; }
.vx-footer-btn:focus-visible { outline: 2px solid ${C.primary}; outline-offset: 2px; }
.vx-card-enter { animation: fadeUp 0.2s ease-out both; }
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
`;
