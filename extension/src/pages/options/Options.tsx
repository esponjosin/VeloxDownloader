import React, { useState, useEffect } from 'react';
import logo from '@assets/img/logo.png';
import '@pages/options/Options.css';
import { useI18n } from '@src/useI18n';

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
  lastDate?: string;
}

type TabType = 'general' | 'blocked' | 'allowed' | 'paused' | 'stats';

const COLORS = {
  primary: '#00E5FF',
  cyan: '#00E5FF',
  purple: '#7C3AED',
  background: '#030304',
  surface: '#08090C',
};

function SvgIcon({ children, size = 15 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {children}
    </svg>
  );
}
const IconSettings = () => <SvgIcon><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></SvgIcon>;
const IconBlocked = () => <SvgIcon><circle cx="12" cy="12" r="10" /><line x1="4.93" y1="4.93" x2="19.07" y2="19.07" /></SvgIcon>;
const IconAllowed = () => <SvgIcon><path d="M20 6 9 17l-5-5" /></SvgIcon>;
const IconPaused = () => <SvgIcon><circle cx="12" cy="12" r="10" /><line x1="10" y1="15" x2="10" y2="9" /><line x1="14" y1="15" x2="14" y2="9" /></SvgIcon>;
const IconStats = () => <SvgIcon><path d="M3 3v18h18" /><path d="m7 14 4-4 3 3 5-6" /></SvgIcon>;
const IconPlus = () => <SvgIcon size={14}><path d="M12 5v14M5 12h14" /></SvgIcon>;
const IconX = () => <SvgIcon size={13}><path d="M18 6 6 18M6 6l12 12" /></SvgIcon>;
const IconPlay = () => <SvgIcon size={12}><polygon points="6 4 20 12 6 20 6 4" /></SvgIcon>;
const IconPause = () => <SvgIcon size={12}><rect x="6" y="4" width="4" height="16" /><rect x="14" y="4" width="4" height="16" /></SvgIcon>;

export default function Options() {
  const { lang, t, setLang } = useI18n();
  const [activeTab, setActiveTab] = useState<TabType>('general');
  const [config, setConfig] = useState<VeloxConfig | null>(null);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [loading, setLoading] = useState(true);

  // Input states
  const [blockedInput, setBlockedInput] = useState('');
  const [allowedInput, setAllowedInput] = useState('');
  const [pausedSearch, setPausedSearch] = useState('');
  const [statsSearch, setStatsSearch] = useState('');

  // Filter helpers
  const filteredPausedDomains = Object.keys(config?.domainPause || {}).filter(domain =>
    domain.toLowerCase().includes(pausedSearch.toLowerCase())
  );
  const filteredStatsDomains = stats?.domains.filter(domain =>
    domain.toLowerCase().includes(statsSearch.toLowerCase())
  ) || [];

  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    try {
      const [configData, statsData] = await Promise.all([
        browser.runtime.sendMessage({ type: 'get_config' }),
        browser.runtime.sendMessage({ type: 'get_stats' }),
      ]);
      if (configData.success && configData.config) {
        setConfig(configData.config);
      }
      if (statsData.success && statsData.stats) {
        setStats(statsData.stats);
      }
    } catch (error) {
      console.error('Error loading data:', error);
    } finally {
      setLoading(false);
    }
  }

  async function updateConfig(updates: Partial<VeloxConfig>) {
    if (!config) return;
    const newConfig = { ...config, ...updates };
    await browser.runtime.sendMessage({ type: 'set_config', payload: newConfig });
    setConfig(newConfig);
  }

  async function addBlockedDomain() {
    const domain = blockedInput.trim().toLowerCase().replace(/^www\./, '');
    if (!domain || !config) return;
    if (config.blockedDomains.includes(domain)) {
      setBlockedInput('');
      return;
    }
    const newBlocked = [...config.blockedDomains, domain];
    await updateConfig({ blockedDomains: newBlocked });
    setBlockedInput('');
  }

  async function removeBlockedDomain(index: number) {
    if (!config) return;
    const newBlocked = config.blockedDomains.filter((_, i) => i !== index);
    await updateConfig({ blockedDomains: newBlocked });
  }

  async function addAllowedDomain() {
    const domain = allowedInput.trim().toLowerCase().replace(/^www\./, '');
    if (!domain || !config) return;
    if (config.allowedDomains.includes(domain)) {
      setAllowedInput('');
      return;
    }
    const newAllowed = [...config.allowedDomains, domain];
    await updateConfig({ allowedDomains: newAllowed });
    setAllowedInput('');
  }

  async function removeAllowedDomain(index: number) {
    if (!config) return;
    const newAllowed = config.allowedDomains.filter((_, i) => i !== index);
    await updateConfig({ allowedDomains: newAllowed });
  }

  async function toggleDomainPause(domain: string) {
    if (!config) return;
    const newPause = { ...config.domainPause };
    newPause[domain] = !newPause[domain];
    await updateConfig({ domainPause: newPause });
  }

  async function exportConfig() {
    const response = await browser.runtime.sendMessage({ type: 'export_config' });
    if (response.success) {
      const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `velox-config-${new Date().toISOString().split('T')[0]}.json`;
      a.click();
      URL.revokeObjectURL(url);
    }
  }

  async function importConfig() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = async (e) => {
      const file = (e.target as HTMLInputElement).files?.[0];
      if (!file) return;
      const text = await file.text();
      try {
        const data = JSON.parse(text);
        await browser.runtime.sendMessage({ type: 'import_config', payload: data });
        await loadData();
      } catch (error) {
        console.error('Error importing config:', error);
      }
    };
    input.click();
  }

  async function resetStats() {
    await browser.runtime.sendMessage({ type: 'reset_stats' });
    await loadData();
  }

  if (loading || !config) {
    return (
      <div className="options-container" style={{ backgroundColor: COLORS.background }}>
        <div className="main-content" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '100vh' }}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            <div style={{ position: 'relative' }}>
              <div style={{
                width: 52, height: 52, borderRadius: 14,
                background: `linear-gradient(135deg, ${COLORS.primary} 0%, ${COLORS.purple} 100%)`,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: '0 0 20px rgba(0,229,255,0.25)',
              }}>
                <svg width="24" height="24" fill="none" viewBox="0 0 24 24" stroke="white" style={{ animation: 'spin 1.2s linear infinite' }}>
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
              </div>
              <div style={{
                position: 'absolute', bottom: -2, right: -2,
                width: 10, height: 10, borderRadius: '50%',
                backgroundColor: COLORS.primary,
                border: `2px solid ${COLORS.background}`,
                boxShadow: '0 0 8px rgba(0,229,255,0.6)',
                animation: 'pulse 2s ease-in-out infinite',
              }} />
            </div>
            <div style={{ color: '#B0B8C9', fontWeight: 500, fontSize: 14 }}>{t('options.loading')}</div>
          </div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } } @keyframes pulse { 0%,100% { opacity:1; } 50% { opacity:0.4; } }`}</style>
      </div>
    );
  }

  return (
    <div className="options-container">
      {/* Sidebar */}
      <div className="sidebar">
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <img src={logo} alt="Velox" />
            <span>Velox</span>
          </div>
        </div>
        <nav className="sidebar-nav">
          <button
            type="button"
            className={`nav-item ${activeTab === 'general' ? 'active' : ''}`}
            aria-current={activeTab === 'general' ? 'page' : undefined}
            onClick={() => setActiveTab('general')}
          >
            <span className="nav-icon"><IconSettings /></span> {t('options.nav.general')}
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'blocked' ? 'active' : ''}`}
            aria-current={activeTab === 'blocked' ? 'page' : undefined}
            onClick={() => setActiveTab('blocked')}
          >
            <span className="nav-icon"><IconBlocked /></span> {t('options.nav.blocked')}
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'allowed' ? 'active' : ''}`}
            aria-current={activeTab === 'allowed' ? 'page' : undefined}
            onClick={() => setActiveTab('allowed')}
          >
            <span className="nav-icon"><IconAllowed /></span> {t('options.nav.allowed')}
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'paused' ? 'active' : ''}`}
            aria-current={activeTab === 'paused' ? 'page' : undefined}
            onClick={() => setActiveTab('paused')}
          >
            <span className="nav-icon"><IconPaused /></span> {t('options.nav.paused')}
          </button>
          <button
            type="button"
            className={`nav-item ${activeTab === 'stats' ? 'active' : ''}`}
            aria-current={activeTab === 'stats' ? 'page' : undefined}
            onClick={() => setActiveTab('stats')}
          >
            <span className="nav-icon"><IconStats /></span> {t('options.nav.stats')}
          </button>
        </nav>
      </div>

      {/* Main Content */}
      <div className="main-content">
        <div className="content-wrapper">
        {/* General Tab */}
        {activeTab === 'general' && (
          <div>
            <h1 className="page-title">{t('options.general.title')}</h1>
            <p className="page-subtitle">{t('options.general.subtitle')}</p>

            <div className="section">
              <button
                type="button"
                role="switch"
                aria-checked={config.enabled}
                className="toggle-container"
                onClick={() => updateConfig({ enabled: !config.enabled })}
              >
                <div>
                  <div className="toggle-label">{t('options.general.captureEnabled')}</div>
                  <div className="toggle-description">
                    {t('options.general.captureEnabledDesc')}
                  </div>
                </div>
                <div className={`toggle-switch ${config.enabled ? 'active' : ''}`} />
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={config.globalPause}
                className="toggle-container"
                onClick={() => updateConfig({ globalPause: !config.globalPause })}
              >
                <div>
                  <div className="toggle-label">{t('options.general.globalPause')}</div>
                  <div className="toggle-description">
                    {t('options.general.globalPauseDesc')}
                  </div>
                </div>
                <div className={`toggle-switch ${config.globalPause ? 'active' : ''}`} />
              </button>

              <button
                type="button"
                role="switch"
                aria-checked={config.captureAll}
                className="toggle-container"
                onClick={() => updateConfig({ captureAll: !config.captureAll })}
              >
                <div>
                  <div className="toggle-label">{t('options.general.captureAll')}</div>
                  <div className="toggle-description">
                    {t('options.general.captureAllDesc')}
                  </div>
                </div>
                <div className={`toggle-switch ${config.captureAll ? 'active' : ''}`} />
              </button>
            </div>

            <div className="section">
              <h2 className="section-title">{t('options.general.language')}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <select
                  value={lang}
                  aria-label={t('options.general.language')}
                  onChange={(e) => setLang(e.target.value as 'en' | 'es')}
                  className="domain-input"
                  style={{ maxWidth: 260, cursor: 'pointer' }}
                >
                  <option value="es">Español</option>
                  <option value="en">English</option>
                </select>
                <p className="page-subtitle" style={{ margin: 0 }}>{t('options.general.languageDesc')}</p>
              </div>
            </div>

            <div className="section">
              <h2 className="section-title">{t('options.general.importExport')}</h2>
              <div className="import-export">
                <button type="button" className="btn btn-secondary" onClick={exportConfig}>
                  {t('options.general.exportConfig')}
                </button>
                <button type="button" className="btn btn-secondary" onClick={importConfig}>
                  {t('options.general.importConfig')}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Blocked Domains Tab */}
        {activeTab === 'blocked' && (
          <div>
            <h1 className="page-title">{t('options.blocked.title')}</h1>
            <p className="page-subtitle">
              {t('options.blocked.subtitle')}
            </p>

            <div className="domain-list">
              <div className="domain-list-header">
                <input
                  type="text"
                  className="domain-input"
                  aria-label={t('options.blocked.placeholder')}
                  placeholder={t('options.blocked.placeholder')}
                  value={blockedInput}
                  onChange={(e) => setBlockedInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addBlockedDomain()}
                />
                <button type="button" className="btn-icon" aria-label={t('common.add')} onClick={addBlockedDomain}>
                  <IconPlus />
                </button>
              </div>
              <div className="domain-list-items">
                {config.blockedDomains.length === 0 ? (
                  <div className="empty-state">{t('options.blocked.empty')}</div>
                ) : (
                  config.blockedDomains.map((domain, index) => (
                    <div key={index} className="domain-item">
                      <span className="domain-item-text">{domain}</span>
                      <button
                        type="button"
                        className="domain-item-remove"
                        aria-label={`${t('common.delete')} ${domain}`}
                        onClick={() => removeBlockedDomain(index)}
                      >
                        <IconX />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Allowed Domains Tab */}
        {activeTab === 'allowed' && (
          <div>
            <h1 className="page-title">{t('options.allowed.title')}</h1>
            <p className="page-subtitle">
              {t('options.allowed.subtitle')}
            </p>

            <div className="domain-list">
              <div className="domain-list-header">
                <input
                  type="text"
                  className="domain-input"
                  aria-label={t('options.allowed.placeholder')}
                  placeholder={t('options.allowed.placeholder')}
                  value={allowedInput}
                  onChange={(e) => setAllowedInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addAllowedDomain()}
                />
                <button type="button" className="btn-icon" aria-label={t('common.add')} onClick={addAllowedDomain}>
                  <IconPlus />
                </button>
              </div>
              <div className="domain-list-items">
                {config.allowedDomains.length === 0 ? (
                  <div className="empty-state">
                    {config.captureAll
                      ? t('options.allowed.emptyCaptureAll')
                      : t('options.allowed.empty')}
                  </div>
                ) : (
                  config.allowedDomains.map((domain, index) => (
                    <div key={index} className="domain-item">
                      <span className="domain-item-text">{domain}</span>
                      <button
                        type="button"
                        className="domain-item-remove"
                        aria-label={`${t('common.delete')} ${domain}`}
                        onClick={() => removeAllowedDomain(index)}
                      >
                        <IconX />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Paused Domains Tab */}
        {activeTab === 'paused' && (
          <div>
            <h1 className="page-title">{t('options.paused.title')}</h1>
            <p className="page-subtitle">
              {t('options.paused.subtitle')}
            </p>

            <div className="domain-list">
              <div className="domain-list-header">
                <input
                  type="text"
                  className="domain-input"
                  aria-label={t('options.paused.search')}
                  placeholder={t('options.paused.search')}
                  value={pausedSearch}
                  onChange={(e) => setPausedSearch(e.target.value)}
                />
              </div>
              <div className="domain-list-items">
                {filteredPausedDomains.length === 0 ? (
                  <div className="empty-state">{t('options.paused.empty')}</div>
                ) : (
                  filteredPausedDomains.map((domain) => (
                    <div key={domain} className="domain-item">
                      <span className="domain-item-text">
                        {domain}
                        {config.domainPause[domain] && <span className="paused-badge">{t('options.paused.badge')}</span>}
                      </span>
                      <button
                        type="button"
                        className="domain-item-remove domain-item-toggle"
                        onClick={() => toggleDomainPause(domain)}
                      >
                        {config.domainPause[domain] ? <><IconPlay /> {t('options.paused.resume')}</> : <><IconPause /> {t('options.paused.pause')}</>}
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* Stats Tab */}
        {activeTab === 'stats' && (
          <div>
            <h1 className="page-title">{t('options.stats.title')}</h1>
            <p className="page-subtitle">{t('options.stats.subtitle')}</p>

            <div className="stats-grid">
              <div className="stat-card">
                <div className="stat-value">{stats?.today || 0}</div>
                <div className="stat-label">{t('options.stats.today')}</div>
              </div>
              <div className="stat-card">
                <div className="stat-value purple">{stats?.total || 0}</div>
                <div className="stat-label">{t('options.stats.total')}</div>
              </div>
              <div className="stat-card">
                <div className="stat-value purple">{stats?.domains.length || 0}</div>
                <div className="stat-label">{t('options.stats.domains')}</div>
              </div>
            </div>

            <div className="section">
              <h2 className="section-title">{t('options.stats.uniqueDomains')}</h2>
              <div className="domain-list">
                <div className="domain-list-header">
                  <input
                    type="text"
                    className="domain-input"
                    aria-label={t('options.stats.search')}
                    placeholder={t('options.stats.search')}
                    value={statsSearch}
                    onChange={(e) => setStatsSearch(e.target.value)}
                  />
                </div>
                <div className="domain-list-items">
                  {filteredStatsDomains.length === 0 ? (
                    <div className="empty-state">{t('options.stats.empty')}</div>
                  ) : (
                    filteredStatsDomains.map((domain, index) => (
                      <div key={index} className="domain-item">
                        <span className="domain-item-text">{domain}</span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>

            <div className="section">
              <button type="button" className="btn btn-danger" onClick={resetStats}>
                {t('options.stats.reset')}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  </div>
  )
}
