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
  background: '#0A0B10',
  surface: '#0C0D12',
};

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
            className={`nav-item ${activeTab === 'general' ? 'active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            <span className="nav-icon">⚙</span> {t('options.nav.general')}
          </button>
          <button
            className={`nav-item ${activeTab === 'blocked' ? 'active' : ''}`}
            onClick={() => setActiveTab('blocked')}
          >
            <span className="nav-icon">⊘</span> {t('options.nav.blocked')}
          </button>
          <button
            className={`nav-item ${activeTab === 'allowed' ? 'active' : ''}`}
            onClick={() => setActiveTab('allowed')}
          >
            <span className="nav-icon">✓</span> {t('options.nav.allowed')}
          </button>
          <button
            className={`nav-item ${activeTab === 'paused' ? 'active' : ''}`}
            onClick={() => setActiveTab('paused')}
          >
            <span className="nav-icon">⏸</span> {t('options.nav.paused')}
          </button>
          <button
            className={`nav-item ${activeTab === 'stats' ? 'active' : ''}`}
            onClick={() => setActiveTab('stats')}
          >
            <span className="nav-icon">↗</span> {t('options.nav.stats')}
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
              <div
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
              </div>

              <div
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
              </div>

              <div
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
              </div>
            </div>

            <div className="section">
              <h2 className="section-title">{t('options.general.language')}</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <select
                  value={lang}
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
                <button className="btn btn-secondary" onClick={exportConfig}>
                  {t('options.general.exportConfig')}
                </button>
                <button className="btn btn-secondary" onClick={importConfig}>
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
                  placeholder={t('options.blocked.placeholder')}
                  value={blockedInput}
                  onChange={(e) => setBlockedInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addBlockedDomain()}
                />
                <button className="btn-icon" onClick={addBlockedDomain}>
                  +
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
                        className="domain-item-remove"
                        onClick={() => removeBlockedDomain(index)}
                      >
                        ×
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
                  placeholder={t('options.allowed.placeholder')}
                  value={allowedInput}
                  onChange={(e) => setAllowedInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && addAllowedDomain()}
                />
                <button className="btn-icon" onClick={addAllowedDomain}>
                  +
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
                        className="domain-item-remove"
                        onClick={() => removeAllowedDomain(index)}
                      >
                        ×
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
                        className="domain-item-remove"
                        onClick={() => toggleDomainPause(domain)}
                      >
                        {config.domainPause[domain] ? `▶ ${t('options.paused.resume')}` : `⏸ ${t('options.paused.pause')}`}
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
              <button className="btn btn-danger" onClick={resetStats}>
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
