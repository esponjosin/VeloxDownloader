"use client"

import { useTranslation } from 'react-i18next'
import type React from "react"
import {
    Download,
    CloudCog,
    CircleStop,
    Pause,
    FileX,
    Settings,
    Maximize2,
    X,
    Minus,
    Zap,
    ListRestart,
    Globe,
    Shield,
    RefreshCw,
    FolderOpen,
    Loader,
    AlertTriangle,
    ExternalLink
} from "lucide-react"
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useState } from "react"
import { createPortal } from "react-dom"
import type { Queue, FileItem } from "../lib/file-types"
import { Trash2, Play, Plus } from "lucide-react"
import { invoke } from '@tauri-apps/api/core'

interface ToolbarProps {
    onAddDownload: () => void
    onResume: () => void
    onStop: () => void
    onStopAll: () => void
    onDelete: () => void
    hasSelection: boolean
    globalSpeed?: number
    currentSpeed?: number
    onSpeedChange?: (speed: number) => void
    maxConcurrent?: number
    onMaxConcurrentChange?: (max: number) => void
    defaultConnections?: number
    onDefaultConnectionsChange?: (conn: number) => void
    defaultDownloadFolder?: string
    onDefaultDownloadFolderChange?: (folder: string) => void
    queues?: Queue[]
    onCreateQueue?: (name: string) => void
    onStartQueue?: (id: string) => void
    onPauseQueue?: (id: string) => void
    onDeleteQueue?: (id: string) => void
    files?: FileItem[]
}

export function Toolbar({
    onAddDownload,
    onResume,
    onStop,
    onStopAll,
    onDelete,
    hasSelection,
    globalSpeed = 0,
    currentSpeed = 0,
    onSpeedChange,
    maxConcurrent = 3,
    onMaxConcurrentChange,
    defaultConnections = 8,
    onDefaultConnectionsChange,
    defaultDownloadFolder = '',
    onDefaultDownloadFolderChange,
    queues = [],
    onCreateQueue,
    onStartQueue,
    onPauseQueue,
    onDeleteQueue,
    files = [],
}: ToolbarProps) {
    const [showSettings, setShowSettings] = useState(false)
    const [tempSpeedVal, setTempSpeedVal] = useState(0)
    const [tempSpeedUnit, setTempSpeedUnit] = useState(1024 * 1024) // Default MB/s
    const [tempConcurrent, setTempConcurrent] = useState(maxConcurrent)
    const [tempConnections, setTempConnections] = useState(defaultConnections)
    const [tempDownloadFolder, setTempDownloadFolder] = useState(defaultDownloadFolder)
    const [showQueues, setShowQueues] = useState(false)
    const [newQueueName, setNewQueueName] = useState('')
    const { t, i18n } = useTranslation()

    // Premium Settings State
    const [activeTab, setActiveTab] = useState<'downloads' | 'blocked' | 'proxy' | 'updates'>('downloads')
    const [blockedDomains, setBlockedDomains] = useState<string[]>([])
    const [newBlockedDomain, setNewBlockedDomain] = useState('')

    // Proxy State
    const [proxyList, setProxyList] = useState<string[]>([])
    const [proxyHost, setProxyHost] = useState('')
    const [proxyType, setProxyType] = useState('http')

    // GitHub Updates State
    const [checkingUpdate, setCheckingUpdate] = useState(false)
    const [updateResult, setUpdateResult] = useState<any>(null)
    const [updateError, setUpdateError] = useState<string | null>(null)

    // Native Host registration state
    const [registeringHost, setRegisteringHost] = useState(false)
    const [hostRegisterResult, setHostRegisterResult] = useState<string | null>(null)

    const handleMinimize = async () => {
        try {
            const appWindow = getCurrentWindow()
            await appWindow.minimize()
        } catch (e) {
            console.error('Failed to minimize:', e)
        }
    }

    const handleMaximize = async () => {
        try {
            const appWindow = getCurrentWindow()
            const maximized = await appWindow.isMaximized()
            if (maximized) {
                await appWindow.unmaximize()
            } else {
                await appWindow.maximize()
            }
        } catch (e) {
            console.error('Failed to maximize:', e)
        }
    }

    const handleClose = async () => {
        try {
            const appWindow = getCurrentWindow()
            await appWindow.close()
        } catch (e) {
            console.error('Failed to close:', e)
        }
    }

    const formatSpeed = (bytes: number) => {
        if (bytes === 0) return "∞"
        const units = ["B", "KB", "MB", "GB"]
        const k = 1024
        const i = Math.floor(Math.log(bytes) / Math.log(k))
        return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${units[i]}/s`
    }

    const handleSaveSettings = async () => {
        onSpeedChange?.(tempSpeedVal * tempSpeedUnit)
        onMaxConcurrentChange?.(tempConcurrent)
        onDefaultConnectionsChange?.(tempConnections)
        onDefaultDownloadFolderChange?.(tempDownloadFolder)

        // Save to Rust backend config
        try {
            await invoke('update_blocked_domains', { domains: blockedDomains })
            await invoke('update_proxies', { proxies: proxyList })
            await invoke('update_config', { key: 'defaultDownloadFolder', value: tempDownloadFolder })
        } catch (e) {
            console.error('Failed to save settings:', e)
        }

        setShowSettings(false)
    }

    const handleSelectDefaultFolder = async () => {
        try {
            const selectedFolder: string = await invoke('pick_folder')
            setTempDownloadFolder(selectedFolder)
        } catch (error) {
            console.error('Failed to pick folder:', error)
        }
    }

    const handleOpenSettings = async () => {
        // Fetch config from Rust
        try {
            const response: any = await invoke('get_config')
            if (response?.code === 1 && response.config) {
                setBlockedDomains(response.config.blockedDomains || [])
                setProxyList(response.config.proxies || [])
                setTempDownloadFolder(response.config.defaultDownloadFolder || '')
            }
        } catch (e) {
            console.error('Failed to fetch blocked domains config:', e)
        }

        // Initialize temp speed from bytes
        if (globalSpeed === 0) {
            setTempSpeedVal(0)
            setTempSpeedUnit(1024 * 1024)
        } else if (globalSpeed >= 1024 * 1024 * 1024 && globalSpeed % (1024 * 1024 * 1024) === 0) {
            setTempSpeedVal(globalSpeed / (1024 * 1024 * 1024))
            setTempSpeedUnit(1024 * 1024 * 1024)
        } else if (globalSpeed >= 1024 * 1024 && globalSpeed % (1024 * 1024) === 0) {
            setTempSpeedVal(globalSpeed / (1024 * 1024))
            setTempSpeedUnit(1024 * 1024)
        } else if (globalSpeed >= 1024 && globalSpeed % 1024 === 0) {
            setTempSpeedVal(globalSpeed / 1024)
            setTempSpeedUnit(1024)
        } else {
            setTempSpeedVal(globalSpeed)
            setTempSpeedUnit(1)
        }

        setTempConcurrent(maxConcurrent)
        setTempConnections(defaultConnections)
        setActiveTab('downloads')
        setUpdateResult(null)
        setUpdateError(null)
        setShowSettings(true)
    }

    const handleRegisterNativeHost = async () => {
        setRegisteringHost(true)
        setHostRegisterResult(null)
        try {
            const res = await invoke<string>('register_native_host')
            setHostRegisterResult(res)
        } catch (e: any) {
            setHostRegisterResult('Error: ' + String(e))
        } finally {
            setRegisteringHost(false)
        }
    }

    const handleCheckUpdates = async () => {
        setCheckingUpdate(true)
        setUpdateResult(null)
        setUpdateError(null)
        try {
            const res = await invoke<any>('check_for_updates')
            setUpdateResult(res)
        } catch (e: any) {
            setUpdateError(String(e))
        } finally {
            setCheckingUpdate(false)
        }
    }

    const handleAddBlockedDomain = () => {
        const clean = newBlockedDomain.trim().toLowerCase().replace(/^www\./, '')
        if (clean && !blockedDomains.includes(clean)) {
            setBlockedDomains(prev => [...prev, clean])
            setNewBlockedDomain('')
        }
    }

    const handleRemoveBlockedDomain = (domain: string) => {
        setBlockedDomains(prev => prev.filter(d => d !== domain))
    }

    const handleAddProxy = () => {
        const clean = proxyHost.trim()
        if (!clean) return
        const proxyUrl = `${proxyType}://${clean}`
        if (!proxyList.includes(proxyUrl)) {
            setProxyList(prev => [...prev, proxyUrl])
            setProxyHost('')
        }
    }

    const handleRemoveProxy = (idx: number) => {
        setProxyList(prev => prev.filter((_, i) => i !== idx))
    }

    return (
        <div className="bg-background border-b border-white/[0.04] flex flex-col shrink-0 relative overflow-hidden no-select">


            {/* Combined SaaS Header + Toolbar Row */}
            <div className="grid grid-cols-3 items-center px-4 py-2 drag-region relative z-10 w-full">
                
    {/* Logo and Brand */}
    <div className="flex items-center gap-2.5 justify-self-start">
        <div className="relative shrink-0">
            {/* Contenedor de logo un poco más grande */}
            <div className="w-8 h-8 rounded-lg bg-elevated border border-white/[0.06] flex items-center justify-center shadow-glow-cyan-sm">
                <img src="/icon.png" alt="Velox" className="w-4.5 h-4.5 object-contain" />
            </div>
        </div>
        <div className="flex flex-col leading-tight">
            {/* Texto velox: de text-xs a text-[14px] (+2px) */}
            <span className="font-bold text-[14px] tracking-tight text-white">Velox</span>
            {/* Downloader: de text-[8px] a text-[10px] (+2px) */}
            <span className="text-[10px] text-muted-foreground font-semibold tracking-wider uppercase opacity-80">Downloader</span>
        </div>
    </div>

    {/* 2. Middle Control Buttons (Agrandados) */}
    <div className="no-drag flex items-center gap-1.5 bg-secondary border border-white/[0.04] px-2 py-1 rounded-full justify-self-center">
        <button
            onClick={onAddDownload}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-primary text-primary-foreground text-[13px] font-bold transition-all duration-200 active:scale-[0.97]"
            title={t('toolbar.add')}
        >
            <Plus className="h-3.5 w-3.5 stroke-[3.5]" />
            <span>{t('toolbar.add')}</span>
        </button>

        <div className="w-px h-4 bg-white/[0.08] mx-0.5" />

        <ToolbarIconButton
            icon={<CloudCog className="h-4 w-4" />}
            onClick={onResume}
            disabled={!hasSelection}
            label={t('toolbar.resume')}
        />
        <ToolbarIconButton
            icon={<CircleStop className="h-4 w-4" />}
            onClick={onStop}
            disabled={!hasSelection}
            label={t('toolbar.stop')}
        />
        <ToolbarIconButton
            icon={<Pause className="h-4 w-4" />}
            onClick={onStopAll}
            label={t('toolbar.stopAll')}
        />
        <ToolbarIconButton
            icon={<FileX className="h-4 w-4" />}
            onClick={onDelete}
            disabled={!hasSelection}
            label={t('toolbar.delete')}
            destructive
        />

        <div className="w-px h-4 bg-white/[0.08] mx-0.5" />

        <button
            onClick={() => setShowQueues(true)}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[13px] font-semibold transition-all duration-200 ${
                queues.length > 0
                    ? "bg-accent/15 text-accent border border-accent/20 hover:bg-accent/25"
                    : "text-muted-foreground hover:text-white hover:bg-white/[0.04]"
            }`}
            title={t('toolbar.queues')}
        >
            <ListRestart className="h-4 w-4" />
            <span className="hidden md:inline">{t('toolbar.queues')}</span>
        </button>
    </div>

    {/* 3. Status Badges & Window Controls */}
    <div className="no-drag flex items-center gap-3 justify-self-end">
        {currentSpeed > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-primary/5 border border-primary/20">
                <Zap className="h-3.5 w-3.5 text-primary" />
                <span className="text-[12px] font-bold text-primary font-mono tracking-tight">{formatSpeed(currentSpeed)}</span>
            </div>
        )}

        <div className="hidden lg:flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.02] border border-white/[0.05]">
            <span className="w-1.5 h-1.5 rounded-full bg-primary" />
            {/* Slots: de 9px a 11px */}
            <span className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">{maxConcurrent} slots</span>
        </div>

        <button
            onClick={handleOpenSettings}
            className="p-2 rounded-lg bg-white/[0.02] border border-white/[0.05] text-muted-foreground hover:text-white hover:bg-white/[0.06] transition-all"
            title={t('toolbar.settings')}
        >
            <Settings className="h-4.5 w-4.5" />
        </button>

        <div className="w-px h-6 bg-white/[0.08]" />

        <div className="flex items-center gap-1 bg-white/[0.01] border border-white/[0.03] px-1 py-1 rounded-lg">
            <button onClick={handleMinimize} className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-white/[0.06] transition-colors">
                <Minus className="h-3 w-3 text-muted-foreground hover:text-white" />
            </button>
            <button onClick={handleMaximize} className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-white/[0.06] transition-colors">
                <Maximize2 className="h-3 w-3 text-muted-foreground hover:text-white" />
            </button>
            <button onClick={handleClose} className="h-6 w-6 rounded-md flex items-center justify-center hover:bg-red-500/20 transition-colors group">
                <X className="h-3 w-3 text-muted-foreground group-hover:text-red-400" />
            </button>
        </div>
    </div>
</div>

            {/* Redesigned Premium AMOLED Tabbed Settings Modal */}
            {showSettings && createPortal(
                <div
                    className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 animate-fade-in"
                    onClick={() => setShowSettings(false)}
                >
                    <div
                        className="bg-card border border-white/[0.05] rounded-2xl w-[600px] max-w-[95vw] h-[500px] max-h-[90vh] shadow-2xl shadow-black/50 relative overflow-hidden dialog-enter flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >

                        {/* Modal Header */}
                        <div className="px-6 py-4 border-b border-white/[0.04] flex items-center justify-between shrink-0 relative z-10">
                            <h3 className="text-md font-bold tracking-tight text-white flex items-center gap-2.5">
                                <Settings className="h-4.5 w-4.5 text-primary" />
                                {t('toolbar.settings')}
                            </h3>
                            <button
                                onClick={() => setShowSettings(false)}
                                className="text-muted-foreground hover:text-white hover:bg-white/[0.05] p-1.5 rounded-xl transition-colors"
                            >
                                <X className="h-4.5 w-4.5" />
                            </button>
                        </div>

                        {/* Native Host Status Section */}
                        <div className="px-6 py-2 border-b border-white/[0.04] flex items-center justify-between gap-3 relative z-10 bg-white/[0.01]">
                            <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                                <span className="font-mono">{t('toolbar.nativeHostStatus')}</span>
                            </div>
                            <div className="flex items-center gap-2">
                                {hostRegisterResult && (
                                    <span className="text-[10px] text-primary font-mono truncate max-w-[200px]">
                                        {hostRegisterResult.includes('Error') ? (
                                            <span className="text-red-400">{hostRegisterResult}</span>
                                        ) : (
                                            t('toolbar.nativeHostRegistered')
                                        )}
                                    </span>
                                )}
                                <button
                                    onClick={handleRegisterNativeHost}
                                    disabled={registeringHost}
                                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold uppercase tracking-wider bg-primary/10 border border-primary/20 text-primary transition-all hover:bg-primary/20 disabled:opacity-50"
                                >
                                    {registeringHost ? (
                                        <>
                                            <Loader className="h-3 w-3 animate-spin mr-1" />
                                            {t('toolbar.registering')}
                                        </>
                                    ) : (
                                        <>
                                            <Shield className="h-3 w-3 mr-1" />
                                            {t('toolbar.autoRegister')}
                                        </>
                                    )}
                                </button>
                            </div>
                        </div>

                        {/* Modal Body: Left Sidebar Tabs + Right Pane */}
                        <div className="flex flex-1 overflow-hidden relative z-10">
                            {/* Left Navigation Menu */}
                            <div className="w-48 border-r border-white/[0.04] p-3 flex flex-col gap-1 shrink-0 bg-white/[0.01]">
                                <TabButton
                                    icon={<Download className="h-4 w-4" />}
                                    label={t('toolbar.tabDownloads')}
                                    active={activeTab === 'downloads'}
                                    onClick={() => setActiveTab('downloads')}
                                />
                                <TabButton
                                    icon={<Shield className="h-4 w-4" />}
                                    label={t('toolbar.tabBlocked')}
                                    active={activeTab === 'blocked'}
                                    onClick={() => setActiveTab('blocked')}
                                />
                                <TabButton
                                    icon={<Globe className="h-4 w-4" />}
                                    label={t('toolbar.tabProxy')}
                                    active={activeTab === 'proxy'}
                                    onClick={() => setActiveTab('proxy')}
                                />
                                <TabButton
                                    icon={<RefreshCw className="h-4 w-4" />}
                                    label={t('toolbar.tabUpdates')}
                                    active={activeTab === 'updates'}
                                    onClick={() => setActiveTab('updates')}
                                />
                            </div>

                            {/* Right Panel Content */}
                            <div className="flex-1 overflow-y-auto p-6 scrollbar-thin">
                                {activeTab === 'downloads' && (
                                    <div className="space-y-5">
                                        <div className="group">
                                            <label className="text-[10px] font-bold text-muted-foreground mb-1.5 block uppercase tracking-wider">
                                                {t('toolbar.speedLimitLabel')} <span className="text-primary font-mono">(0 = {t('speed.unlimited')})</span>
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="number"
                                                    min="0"
                                                    value={tempSpeedVal}
                                                    onChange={(e) => setTempSpeedVal(Number(e.target.value))}
                                                    className="flex-1 bg-background border border-white/[0.05] text-white rounded-xl px-3 py-2 text-sm outline-none focus:border-primary transition-all font-mono"
                                                    placeholder="0"
                                                />
                                                <select
                                                    value={tempSpeedUnit}
                                                    onChange={(e) => setTempSpeedUnit(Number(e.target.value))}
                                                    className="bg-background border border-white/[0.05] text-white rounded-xl px-3 py-2 text-sm outline-none focus:border-primary transition-all cursor-pointer font-mono"
                                                >
                                                    <option value={1}>B/s</option>
                                                    <option value={1024}>KB/s</option>
                                                    <option value={1024 * 1024}>MB/s</option>
                                                    <option value={1024 * 1024 * 1024}>GB/s</option>
                                                </select>
                                            </div>
                                        </div>

                                        <div className="group">
                                            <label className="text-[10px] font-bold text-muted-foreground mb-1.5 block uppercase tracking-wider">
                                                {t('toolbar.simultaneousLabel')}
                                            </label>
                                            <div className="flex items-center gap-3 bg-background border border-white/[0.05] px-3 py-2 rounded-xl">
                                                <input
                                                    type="range"
                                                    min="1"
                                                    max="10"
                                                    value={tempConcurrent}
                                                    onChange={(e) => setTempConcurrent(Number(e.target.value))}
                                                    className="flex-1 h-1 bg-white/[0.1] rounded-lg appearance-none cursor-pointer accent-primary"
                                                />
                                                <span className="text-xs font-bold font-mono text-primary w-8 text-right bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                                                    {tempConcurrent}
                                                </span>
                                            </div>
                                        </div>

                                        <div className="group">
                                            <label className="text-[10px] font-bold text-muted-foreground mb-1.5 block uppercase tracking-wider">
                                                {t('toolbar.connectionsLabel')}
                                            </label>
                                            <div className="flex items-center gap-3 bg-background border border-white/[0.05] px-3 py-2 rounded-xl">
                                                <input
                                                    type="range"
                                                    min="1"
                                                    max="32"
                                                    value={tempConnections}
                                                    onChange={(e) => setTempConnections(Number(e.target.value))}
                                                    className="flex-1 h-1 bg-white/[0.1] rounded-lg appearance-none cursor-pointer accent-primary"
                                                />
                                                <span className="text-xs font-bold font-mono text-primary w-8 text-right bg-primary/10 px-2 py-0.5 rounded border border-primary/20">
                                                    {tempConnections}
                                                </span>
                                            </div>
                                        </div>

                                        {/* Default Download Folder */}
                                        <div className="group border-t border-white/[0.04] pt-4">
                                            <label className="text-[10px] font-bold text-muted-foreground mb-1.5 block uppercase tracking-wider">
                                                {t('toolbar.defaultDownloadFolder')}
                                            </label>
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="text"
                                                    value={tempDownloadFolder}
                                                    onChange={(e) => setTempDownloadFolder(e.target.value)}
                                                    placeholder="C:\Users\...\Downloads"
                                                    className="flex-1 bg-background border border-white/[0.05] text-white rounded-xl px-3 py-2 text-sm outline-none focus:border-primary transition-all font-mono"
                                                />
                                                <button
                                                    type="button"
                                                    onClick={handleSelectDefaultFolder}
                                                    className="h-9.5 px-3 bg-secondary/50 border border-white/[0.05] hover:bg-muted flex-shrink-0 rounded-xl text-muted-foreground hover:text-white transition-colors"
                                                    title="Select folder"
                                                >
                                                    <FolderOpen className="h-4 w-4" />
                                                </button>
                                            </div>
                                            <p className="text-[10px] text-muted-foreground/60 mt-1.5 leading-relaxed">
                                                {t('toolbar.downloadFolderHint')}
                                            </p>
                                        </div>

                                        {/* Language Dropdown */}
                                        <div className="group border-t border-white/[0.04] pt-4">
                                            <label className="text-[10px] font-bold text-muted-foreground mb-1.5 block uppercase tracking-wider">
                                                {t('toolbar.languageLabel')}
                                            </label>
                                            <select
                                                value={i18n.language}
                                                onChange={(e) => i18n.changeLanguage(e.target.value)}
                                                className="w-full bg-background border border-white/[0.05] text-white rounded-xl px-3 py-2 text-sm outline-none focus:border-primary transition-all cursor-pointer"
                                            >
                                                <option value="es">Español (ES)</option>
                                                <option value="en">English (EN)</option>
                                            </select>
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'blocked' && (
                                    <div className="space-y-4 flex flex-col h-full">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block shrink-0">
                                            {t('toolbar.blockedFilterLabel')}
                                        </label>
                                        <div className="flex gap-2 shrink-0">
                                            <input
                                                type="text"
                                                placeholder={t('toolbar.blockedPlaceholder')}
                                                value={newBlockedDomain}
                                                onChange={e => setNewBlockedDomain(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter') handleAddBlockedDomain() }}
                                                className="flex-1 bg-background border border-white/[0.05] text-white rounded-xl h-9.5 px-3 text-sm outline-none focus:border-primary transition-all"
                                            />
                                            <button
                                                onClick={handleAddBlockedDomain}
                                                className="bg-primary hover:opacity-90 text-black h-9.5 px-4 rounded-xl text-xs font-bold shrink-0 transition-opacity"
                                            >
                                                {t('toolbar.addDomain')}
                                            </button>
                                        </div>

                                        <div className="flex-1 border border-white/[0.05] rounded-xl overflow-y-auto p-2 bg-background/50 max-h-[220px] scrollbar-thin">
                                            {blockedDomains.length === 0 ? (
                                                <div className="text-center text-muted-foreground py-12 text-xs">
                                                    {t('toolbar.noBlockedDomains')}
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-1 gap-1.5">
                                                    {blockedDomains.map(d => (
                                                        <div key={d} className="flex items-center justify-between bg-white/[0.01] border border-white/[0.04] px-3 py-2 rounded-xl">
                                                            <span className="text-xs font-mono text-white/95">{d}</span>
                                                            <button
                                                                onClick={() => handleRemoveBlockedDomain(d)}
                                                                className="text-red-400 hover:text-red-500 hover:bg-red-500/10 p-1.5 rounded-lg transition-colors"
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'proxy' && (
                                    <div className="space-y-4 flex flex-col h-full">
                                        <label className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider block shrink-0">
                                            Proxy list for multi-IP downloads
                                        </label>
                                        <div className="flex gap-2 shrink-0">
                                            <input
                                                type="text"
                                                placeholder="ip:port (e.g. 127.0.0.1:8080)"
                                                value={proxyHost}
                                                onChange={e => setProxyHost(e.target.value)}
                                                onKeyDown={e => { if (e.key === 'Enter' && proxyHost.trim()) { handleAddProxy() } }}
                                                className="flex-1 bg-background border border-white/[0.05] text-white rounded-xl h-9.5 px-3 text-xs outline-none focus:border-primary transition-all font-mono"
                                            />
                                            <select
                                                value={proxyType}
                                                onChange={e => setProxyType(e.target.value)}
                                                className="bg-background border border-white/[0.05] text-white rounded-xl px-2 h-9.5 text-xs outline-none focus:border-primary transition-all cursor-pointer"
                                            >
                                                <option value="http">HTTP</option>
                                                <option value="https">HTTPS</option>
                                                <option value="socks5">SOCKS5</option>
                                            </select>
                                            <button
                                                onClick={handleAddProxy}
                                                disabled={!proxyHost.trim()}
                                                className="bg-primary hover:opacity-90 text-black h-9.5 px-3 rounded-xl text-xs font-bold shrink-0 transition-opacity"
                                            >
                                                + Add
                                            </button>
                                        </div>

                                        <div className="flex-1 border border-white/[0.05] rounded-xl overflow-y-auto p-2 bg-background/50 max-h-[200px] scrollbar-thin">
                                            {proxyList.length === 0 ? (
                                                <div className="text-center text-muted-foreground py-12 text-xs">
                                                    No proxies configured. Add proxies to rotate IPs and avoid rate limits.
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-1 gap-1.5">
                                                    {proxyList.map((p, i) => (
                                                        <div key={i} className="flex items-center justify-between bg-white/[0.01] border border-white/[0.04] px-3 py-2 rounded-xl">
                                                            <div className="flex items-center gap-2 min-w-0">
                                                                <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-primary/10 border border-primary/20 text-primary shrink-0">
                                                                    {p.split(':')[0]?.includes('socks') ? p.slice(0, p.indexOf(':')) : p.split('://')[1]?.split(':')[0] || p.split(':')[0]}
                                                                </span>
                                                                <span className="text-[11px] font-mono text-white/70 truncate">{p.replace(/https?:\/\/|socks5:\/\//, '')}</span>
                                                            </div>
                                                            <button
                                                                onClick={() => handleRemoveProxy(i)}
                                                                className="text-red-400 hover:text-red-500 hover:bg-red-500/10 p-1.5 rounded-lg transition-colors shrink-0 ml-2"
                                                            >
                                                                <Trash2 className="h-4 w-4" />
                                                            </button>
                                                        </div>
                                                    ))}
                                                </div>
                                            )}
                                        </div>

                                        <div className="flex gap-2 bg-accent/5 border border-accent/15 p-3 rounded-xl relative overflow-hidden shrink-0">
                                            <AlertTriangle className="h-4 w-4 text-accent shrink-0 mt-0.5" />
                                            <span className="text-[10px] text-muted-foreground leading-relaxed">
                                                {t('toolbar.proxyExperimentalDesc')}
                                            </span>
                                        </div>
                                    </div>
                                )}

                                {activeTab === 'updates' && (
                                    <div className="space-y-4">
                                        <div className="flex items-center justify-between bg-white/[0.01] border border-white/[0.04] p-4 rounded-xl">
                                            <div>
                                                <span className="text-[10px] text-muted-foreground uppercase tracking-wider block">{t('toolbar.buildVersion')}</span>
                                                <span className="text-sm font-semibold text-white font-mono">v2.0.0</span>
                                            </div>
                                            <button
                                                onClick={handleCheckUpdates}
                                                disabled={checkingUpdate}
                                                className="bg-primary hover:opacity-90 text-primary-foreground text-xs font-bold px-4 py-2 rounded-xl transition-opacity flex items-center gap-1.5"
                                            >
                                                {checkingUpdate ? (
                                                    <>
                                                        <Loader className="h-3.5 w-3.5 animate-spin" />
                                                        {t('toolbar.checking')}
                                                    </>
                                                ) : (
                                                    <>
                                                        <RefreshCw className="h-3.5 w-3.5" />
                                                        {t('toolbar.checkUpdate')}
                                                    </>
                                                )}
                                            </button>
                                        </div>

                                        {updateResult && (
                                            <div className="space-y-3 animate-slide-up">
                                                {updateResult.isNewer ? (
                                                    <div className="bg-primary/5 border border-primary/20 p-4 rounded-xl space-y-2">
                                                        <span className="text-xs font-bold text-primary uppercase tracking-wider block">{t('toolbar.newVersionAvailable')}</span>
                                                        <div className="text-xs text-white font-semibold">
                                                            VeloxDownloader <span className="text-primary font-mono">v{updateResult.latestVersion}</span> (actualmente v{updateResult.currentVersion})
                                                        </div>
                                                        {updateResult.releaseNotes && (
                                                            <div className="text-[10px] text-muted-foreground bg-background p-2.5 rounded-xl border border-white/[0.04] max-h-[100px] overflow-y-auto whitespace-pre-wrap font-mono scrollbar-thin">
                                                                {updateResult.releaseNotes}
                                                            </div>
                                                        )}
                                                        <a
                                                            href={updateResult.htmlUrl}
                                                            target="_blank"
                                                            rel="noopener noreferrer"
                                                            className="inline-flex items-center gap-1 text-xs text-primary font-semibold hover:underline"
                                                        >
                                                            {t('toolbar.downloadFromGithub')}
                                                            <ExternalLink className="h-3.5 w-3.5" />
                                                        </a>
                                                    </div>
                                                ) : (
                                                    <div className="text-center text-xs text-muted-foreground py-6 border border-white/[0.04] rounded-xl bg-background/30">
                                                        {t('toolbar.alreadyLatest')}
                                                    </div>
                                                )}
                                            </div>
                                        )}

                                        {updateError && (
                                            <div className="bg-red-500/5 border border-red-500/20 p-3 rounded-xl flex gap-2 text-xs text-red-400">
                                                <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                                                <div>
                                                    <span className="font-semibold block">{t('toolbar.updateError')}</span>
                                                    <span className="text-[10px] text-muted-foreground">{updateError}</span>
                                                </div>
                                            </div>
                                        )}
                                    </div>
                                )}
                            </div>
                        </div>

                        {/* Modal Footer */}
                        <div className="px-6 py-4 border-t border-white/[0.04] flex gap-3 justify-end shrink-0 bg-white/[0.01] relative z-10">
                            <button
                                onClick={() => setShowSettings(false)}
                                className="bg-white/[0.02] border border-white/[0.05] text-muted-foreground hover:text-white hover:bg-white/[0.05] px-4 py-2 rounded-xl text-xs font-semibold transition-all"
                            >
                                {t('toolbar.cancelSettings')}
                            </button>
                            <button
                                onClick={handleSaveSettings}
                                className="bg-primary text-black px-5 py-2 rounded-xl text-xs font-bold transition-all active:scale-[0.98]"
                            >
                                {t('toolbar.saveSettings')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}

            {/* Redesigned Queue Dialog */}
            {showQueues && createPortal(
                <div
                    className="fixed inset-0 bg-black/90 backdrop-blur-md flex items-center justify-center z-50 animate-fade-in"
                    onClick={() => setShowQueues(false)}
                >
                    <div
                        className="bg-card border border-white/[0.05] rounded-2xl w-[500px] max-w-[95vw] h-[450px] max-h-[90vh] shadow-2xl shadow-black/50 p-6 relative overflow-hidden dialog-enter flex flex-col"
                        onClick={e => e.stopPropagation()}
                    >
                        {/* Header */}
                        <div className="flex items-center justify-between mb-4 shrink-0">
                            <h3 className="text-md font-bold tracking-tight text-white flex items-center gap-2">
                                <ListRestart className="h-4.5 w-4.5 text-primary" />
                                {t('toolbar.activeQueues')}
                            </h3>
                            <button
                                onClick={() => setShowQueues(false)}
                                className="text-muted-foreground hover:text-white hover:bg-white/[0.05] p-1.5 rounded-xl transition-colors"
                            >
                                <X className="h-4.5 w-4.5" />
                            </button>
                        </div>

                        {/* Input Action */}
                        <div className="flex gap-2 mb-4 shrink-0 bg-white/[0.01] border border-white/[0.03] p-2.5 rounded-xl">
                            <input
                                type="text"
                                placeholder={t('toolbar.queueNamePlaceholder')}
                                value={newQueueName}
                                onChange={e => setNewQueueName(e.target.value)}
                                className="flex-1 bg-background border border-white/[0.05] text-white h-9.5 px-3 rounded-lg focus:border-primary outline-none text-xs"
                            />
                            <button
                                onClick={() => {
                                    if (newQueueName.trim() && onCreateQueue) {
                                        onCreateQueue(newQueueName.trim())
                                        setNewQueueName('')
                                    }
                                }}
                                disabled={!hasSelection || !newQueueName.trim()}
                                className="bg-primary hover:opacity-90 text-black rounded-lg h-9.5 px-3 text-xs font-bold disabled:opacity-30 transition-all flex items-center gap-1"
                            >
                                <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                                {t('toolbar.createQueue')}
                            </button>
                        </div>

                        {/* List */}
                        <div className="overflow-y-auto pr-1 space-y-2.5 relative z-10 flex-1 scrollbar-thin">
                            {queues.length === 0 ? (
                                <div className="text-center text-muted-foreground py-16 text-xs italic">
                                    {t('toolbar.noQueuesYet')}
                                </div>
                            ) : (
                                queues.map(q => (
                                    <div key={q.id} className="bg-white/[0.01] border border-white/[0.03] hover:border-white/[0.06] rounded-xl p-3 transition-colors">
                                        <div className="flex items-center justify-between mb-2">
                                            <span className="font-bold text-xs text-white truncate max-w-[200px]">
                                                {q.name} 
                                                <span className="text-muted-foreground text-[10px] ml-1.5 font-normal">({q.fileIds.length} files)</span>
                                            </span>
                                            <div className="flex gap-0.5 bg-background border border-white/[0.05] p-0.5 rounded-lg">
                                                <button 
                                                    className="h-7 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-white/[0.05] transition-colors" 
                                                    onClick={() => onStartQueue?.(q.id)}
                                                    title="Start Queue"
                                                >
                                                    <Play className="h-3.5 w-3.5 fill-muted-foreground hover:fill-primary stroke-none" />
                                                </button>
                                                <button 
                                                    className="h-7 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-primary hover:bg-white/[0.05] transition-colors" 
                                                    onClick={() => onPauseQueue?.(q.id)}
                                                    title="Pause Queue"
                                                >
                                                    <Pause className="h-3.5 w-3.5" />
                                                </button>
                                                <button 
                                                    className="h-7 w-7 rounded-md flex items-center justify-center text-muted-foreground hover:text-red-400 hover:bg-red-500/10 transition-colors" 
                                                    onClick={() => onDeleteQueue?.(q.id)}
                                                    title="Delete Queue"
                                                >
                                                    <Trash2 className="h-3.5 w-3.5" />
                                                </button>
                                            </div>
                                        </div>
                                        <div className="space-y-1 pl-1 border-l border-white/[0.05]">
                                            {q.fileIds.slice(0, 2).map(fid => {
                                                const file = files.find(f => f.id === fid)
                                                return file ? (
                                                    <div key={fid} className="text-[10px] text-muted-foreground truncate flex items-center gap-1.5">
                                                        <span className="w-1 h-1 rounded-full bg-primary/40" />
                                                        {file.filename}
                                                    </div>
                                                ) : null
                                            })}
                                            {q.fileIds.length > 2 && (
                                                <div className="text-[10px] text-muted-foreground/70 italic ml-2.5">
                                                    {t('toolbar.moreFiles', { count: q.fileIds.length - 2 })}
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                ))
                            )}
                        </div>

                        {/* Footer */}
                        <div className="flex gap-2 mt-4 shrink-0">
                            <button
                                onClick={() => setShowQueues(false)}
                                className="w-full bg-white/[0.02] border border-white/[0.05] text-muted-foreground hover:text-white hover:bg-white/[0.05] py-2 rounded-xl text-xs font-semibold transition-all"
                            >
                                {t('toolbar.close')}
                            </button>
                        </div>
                    </div>
                </div>,
                document.body
            )}
        </div>
    )
}

/* Redesigned Sleek Icon Button Primitive */
interface ToolbarIconButtonProps {
    icon: React.ReactNode
    onClick: () => void
    disabled?: boolean
    label: string
    destructive?: boolean
}

function ToolbarIconButton({ icon, onClick, disabled = false, label, destructive = false }: ToolbarIconButtonProps) {
    return (
        <button
            onClick={onClick}
            disabled={disabled}
            className={`p-1.5 rounded-full transition-all duration-200 ${
                disabled
                    ? "opacity-35 cursor-not-allowed text-muted-foreground"
                    : destructive
                        ? "text-muted-foreground hover:text-red-400 hover:bg-red-500/10 active:scale-95"
                        : "text-muted-foreground hover:text-white hover:bg-white/[0.05] active:scale-95 hover:scale-105"
            }`}
            title={label}
        >
            {icon}
        </button>
    )
}

interface TabButtonProps {
    icon: React.ReactNode
    label: string
    active: boolean
    onClick: () => void
}

function TabButton({ icon, label, active, onClick }: TabButtonProps) {
    return (
        <button
            onClick={onClick}
            className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left text-xs font-semibold border transition-all duration-200 ${
                active
                    ? "bg-primary/10 text-white border-primary/30 shadow-[0_0_12px_rgba(0,229,255,0.06)]"
                    : "border-transparent text-muted-foreground hover:text-white hover:bg-white/[0.03] hover:border-white/5 hover:translate-x-0.5"
            }`}
        >
            <span className={active ? "text-primary" : "text-muted-foreground"}>{icon}</span>
            <span className="truncate">{label}</span>
        </button>
    )
}