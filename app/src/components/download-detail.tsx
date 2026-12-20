"use client"

import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { motion } from 'motion/react'
import {
  X, Copy, Check, HardDrive, Clock, Zap, Layers, File,
  Globe, AlertCircle, ArrowDown
} from 'lucide-react'
import { formatSize, formatSpeed, formatRemaining } from '../lib/formatters'

interface ChunkDetail {
  index: number
  start: number
  end: number
  downloaded: number
  completed: boolean
}

interface DownloadDetail {
  id: string
  url: string
  filename: string
  save_path: string
  total_size: number
  downloaded: number
  progress: number
  speed: number
  status: string
  added_at: string
  file_type: string
  num_chunks: number
  chunks: ChunkDetail[]
  speed_limit: number
  retry_count: number
}

interface DownloadDetailPanelProps {
  fileId: string | null
  onClose: () => void
}

export function DownloadDetailPanel({ fileId, onClose }: DownloadDetailPanelProps) {
  const { t } = useTranslation()
  const [detail, setDetail] = useState<DownloadDetail | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    if (!fileId) {
      setDetail(null)
      return
    }

    let unlisten: (() => void) | undefined
    let disposed = false

    const setup = async () => {
      try {
        const result = await invoke<DownloadDetail>('get_engine_download', { id: fileId })
        if (disposed) return
        if (result) setDetail(result)

        const stop = await listen('download-progress', (event: any) => {
          const payload = typeof event.payload === 'string' ? JSON.parse(event.payload) : event.payload;
          if (payload.id === fileId) {
            setDetail(prev => {
              if (!prev) return prev;

              let updatedChunks = prev.chunks;
              if (payload.chunks && Array.isArray(payload.chunks)) {
                if (updatedChunks && updatedChunks.length === payload.chunks.length) {
                  updatedChunks = updatedChunks.map(c => {
                    const live = payload.chunks.find((lc: any) => lc.index === c.index);
                    if (live) {
                      return { ...c, downloaded: live.downloaded, completed: live.completed, end: live.end };
                    }
                    return c;
                  });
                } else {
                  updatedChunks = payload.chunks.map((c: any) => ({
                    index: c.index,
                    start: c.start,
                    end: c.end,
                    downloaded: c.downloaded,
                    completed: c.completed,
                  }));
                }
              }

              return {
                ...prev,
                progress: payload.progress,
                downloaded: payload.downloaded,
                total_size: payload.total || prev.total_size,
                speed: payload.speed,
                status: payload.status,
                chunks: updatedChunks
              }
            })
          }
        })

        if (disposed) {
          stop()
        } else {
          unlisten = stop
        }
      } catch (e) {
        console.error('Failed to fetch detail or setup listener:', e)
      }
    }

    setup()

    return () => {
      disposed = true
      if (unlisten) unlisten()
    }
  }, [fileId])

  useEffect(() => {
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleEscape)
    return () => document.removeEventListener('keydown', handleEscape)
  }, [onClose])

  if (!fileId) return null

  const handleCopyUrl = async () => {
    if (detail?.url) {
      try {
        await navigator.clipboard.writeText(detail.url)
        setCopied(true)
        setTimeout(() => setCopied(false), 2000)
      } catch { }
    }
  }

  const isActive = detail?.status === 'DOWNLOADING' || detail?.status === 'downloading'
  const isCompleted = detail?.status === 'COMPLETED' || detail?.status === 'completed'
  const isPaused = detail?.status === 'PAUSED' || detail?.status === 'paused'
  const isError = detail?.status === 'ERROR' || detail?.status?.includes('failed')

  const statusStyle = isActive
    ? 'bg-primary/10 text-primary border-primary/20'
    : isCompleted
      ? 'bg-icon-green/10 text-icon-green border-icon-green/20'
      : isPaused
        ? 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20'
        : isError
          ? 'bg-red-500/10 text-red-400 border-red-500/20'
          : 'bg-white/[0.04] text-muted-foreground border-white/[0.06]'

  const statusDot = isActive
    ? 'bg-primary'
    : isCompleted
      ? 'bg-icon-green'
      : isPaused
        ? 'bg-yellow-400'
        : isError
          ? 'bg-red-400'
          : 'bg-muted-foreground'

  const completedChunks = detail?.chunks?.filter(c => c.completed).length ?? 0
  const totalChunks = detail?.chunks?.length ?? 0

  return (
    <>
      {/* Backdrop */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-40 bg-black/80 backdrop-blur-sm"
        onClick={onClose}
      />

      {/* Panel */}
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={detail?.filename || t('detail.loading')}
        initial={{ x: '100%', opacity: 0.6 }}
        animate={{ x: 0, opacity: 1 }}
        exit={{ x: '100%', opacity: 0.6 }}
        transition={{ type: 'spring', stiffness: 360, damping: 34, mass: 0.9 }}
        className="fixed right-0 top-0 bottom-0 z-50 w-[420px] max-w-[90vw] flex flex-col overflow-hidden"
        style={{
          background: 'var(--gradient-panel)',
          borderLeft: '1px solid rgba(255, 255, 255, 0.06)',
          boxShadow: '-16px 0 48px rgba(0, 0, 0, 0.7)',
        }}
      >

        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-white/[0.05] relative z-10 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="relative shrink-0">
              <div className={`w-9 h-9 rounded-xl flex items-center justify-center border transition-colors ${
                isActive
                  ? 'bg-primary/10 border-primary/20'
                  : isCompleted
                    ? 'bg-icon-green/10 border-icon-green/20'
                    : 'bg-white/[0.03] border-white/[0.06]'
              }`}>
                {isActive ? (
                  <ArrowDown className="h-4 w-4 text-primary" />
                ) : isCompleted ? (
                  <Check className="h-4 w-4 text-icon-green" />
                ) : (
                  <File className="h-4 w-4 text-muted-foreground" />
                )}
              </div>
              {isActive && (
                <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-primary rounded-full border-2 border-card" />
              )}
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-bold text-white truncate tracking-tight">
                {detail?.filename || t('detail.loading')}
              </h2>
              <div className="flex items-center gap-1.5 mt-0.5">
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${statusDot}`} />
                <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-md border ${statusStyle}`}>
                  {detail?.status || '...'}
                </span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t('downloadDialog.cancel')}
            className="p-2 rounded-xl hover:bg-white/[0.05] text-muted-foreground hover:text-white transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto scrollbar-thin relative z-10">
          {detail ? (
            <div className="p-4 space-y-4">
              {/* Progress Card */}
              <section className="bg-secondary border border-white/[0.05] rounded-2xl p-4">
                <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full bg-primary" />
                  {t('detail.progress')}
                </h3>

                {/* Main progress bar */}
                <div className="mb-3">
                  <div className="flex justify-between text-xs mb-2">
                    <span className="text-white font-bold font-mono">
                      {detail.progress?.toFixed(1) || 0}%
                    </span>
                    <span className="text-muted-foreground font-mono text-[11px]">
                      {formatSize(detail.downloaded)} / {formatSize(detail.total_size)}
                    </span>
                  </div>
                  <div className="relative h-2 bg-white/[0.04] rounded-full overflow-hidden">
                    <motion.div
                      className={`h-full w-full origin-left rounded-full ${
                        isActive
                          ? 'progress-active'
                          : isCompleted
                            ? 'bg-icon-green'
                            : isError
                              ? 'bg-red-500/60'
                              : 'bg-primary/40'
                      }`}
                      initial={false}
                      animate={{ scaleX: Math.min(Math.max(detail.progress || 0, 0), 100) / 100 }}
                      transition={{ duration: 0.35, ease: 'easeOut' }}
                    />
                  </div>
                </div>

                {/* Stats row */}
                <div className="grid grid-cols-3 gap-2">
                  <DetailStat
                    icon={<Zap className="h-3.5 w-3.5" />}
                    label={t('detail.speed')}
                    value={isActive ? formatSpeed(detail.speed) : '-'}
                    accent="cyan"
                    active={isActive}
                  />
                  <DetailStat
                    icon={<Clock className="h-3.5 w-3.5" />}
                    label={t('detail.remaining')}
                    value={isActive && detail.speed > 0
                      ? formatRemaining(Math.round((detail.total_size - detail.downloaded) / detail.speed))
                      : '-'}
                    accent="blue"
                    active={isActive}
                  />
                  <DetailStat
                    icon={<Layers className="h-3.5 w-3.5" />}
                    label={t('detail.connections')}
                    value={String(detail.num_chunks)}
                    accent="purple"
                  />
                </div>
              </section>

              {/* Chunks Card */}
              {detail.chunks && detail.chunks.length > 0 && (
                <section className="bg-secondary border border-white/[0.05] rounded-2xl p-4">
                  <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-3 flex items-center gap-2">
                    <span className="w-1 h-1 rounded-full bg-accent" />
                    {t('detail.chunks')}
                    <span className="font-mono text-muted-foreground ml-auto">
                      {completedChunks}/{totalChunks}
                    </span>
                  </h3>
                  <div className="space-y-1 max-h-[200px] overflow-y-auto scrollbar-thin pr-1">
                    {detail.chunks.map(chunk => {
                      const chunkSize = chunk.end - chunk.start
                      const chunkProgress = chunkSize > 0 ? (chunk.downloaded / chunkSize) * 100 : 0
                      return (
                        <div
                          key={chunk.index}
                          className="flex items-center gap-2.5 group py-0.5 px-1 -mx-1 rounded-lg hover:bg-white/[0.02] transition-colors"
                        >
                          <span className="text-[10px] text-muted-foreground w-4 text-right shrink-0 font-mono tabular-nums">
                            {chunk.index}
                          </span>
                          <div className="flex-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                            <motion.div
                              className={`h-full w-full origin-left rounded-full ${
                                chunk.completed
                                  ? 'bg-icon-green'
                                  : chunkProgress > 0
                                    ? 'bg-primary/60'
                                    : 'bg-white/[0.06]'
                              }`}
                              initial={false}
                              animate={{ scaleX: Math.min(Math.max(chunkProgress, 0), 100) / 100 }}
                              transition={{ duration: 0.3, ease: 'easeOut' }}
                            />
                          </div>
                          <span className={`text-[10px] w-9 text-right shrink-0 font-mono tabular-nums ${
                            chunk.completed
                              ? 'text-icon-green font-bold'
                              : 'text-muted-foreground'
                          }`}>
                            {chunk.completed ? t('detail.done') : `${chunkProgress.toFixed(0)}%`}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {/* URL Card */}
              <section className="bg-secondary border border-white/[0.05] rounded-2xl p-4">
                <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full bg-primary" />
                  {t('detail.url')}
                </h3>
                <button
                  type="button"
                  className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-xl bg-background border border-white/[0.04] cursor-pointer hover:border-white/[0.08] hover:bg-card transition-all group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onClick={handleCopyUrl}
                  title={t('detail.clickToCopy')}
                  aria-label={copied ? t('detail.copied') : t('detail.clickToCopy')}
                >
                  {copied ? (
                    <Check className="h-3.5 w-3.5 text-icon-green shrink-0" />
                  ) : (
                    <Copy className="h-3.5 w-3.5 text-muted-foreground shrink-0 group-hover:text-primary transition-colors" />
                  )}
                  <span className={`text-xs truncate font-mono ${
                    copied ? 'text-icon-green' : 'text-muted-foreground'
                  }`}>
                    {copied ? t('detail.copied') : detail.url}
                  </span>
                </button>
              </section>

              {/* Metadata Card */}
              <section className="bg-secondary border border-white/[0.05] rounded-2xl p-4">
                <h3 className="text-[10px] font-bold text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-2">
                  <span className="w-1 h-1 rounded-full bg-icon-blue" />
                  {t('detail.details')}
                </h3>
                <div className="space-y-0.5">
                  <DetailMeta
                    icon={<HardDrive className="h-3.5 w-3.5" />}
                    label={t('detail.destination')}
                    value={detail.save_path}
                  />
                  <DetailMeta
                    icon={<File className="h-3.5 w-3.5" />}
                    label={t('detail.type')}
                    value={detail.file_type}
                  />
                  <DetailMeta
                    icon={<Clock className="h-3.5 w-3.5" />}
                    label={t('detail.added')}
                    value={detail.added_at ? new Date(detail.added_at).toLocaleString() : '-'}
                  />
                  {detail.speed_limit > 0 && (
                    <DetailMeta
                      icon={<Zap className="h-3.5 w-3.5" />}
                      label={t('detail.speedLimit')}
                      value={formatSpeed(detail.speed_limit)}
                    />
                  )}
                  {detail.retry_count > 0 && (
                    <DetailMeta
                      icon={<AlertCircle className="h-3.5 w-3.5" />}
                      label={t('detail.retries')}
                      value={String(detail.retry_count)}
                      warning
                    />
                  )}
                  {detail.url && (
                    <DetailMeta
                      icon={<Globe className="h-3.5 w-3.5" />}
                      label={t('detail.domain')}
                      value={(() => { try { return new URL(detail.url).hostname } catch { return '-' } })()}
                    />
                  )}
                </div>
              </section>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center h-60 gap-3">
              <div className="w-8 h-8 border-2 border-primary/20 border-t-primary rounded-full animate-spin" />
              <span className="text-xs text-muted-foreground">{t('detail.loading')}</span>
            </div>
          )}
        </div>
      </motion.div>
    </>
  )
}

function DetailStat({
  icon, label, value, accent, active
}: {
  icon: React.ReactNode
  label: string
  value: string
  accent: 'cyan' | 'blue' | 'purple'
  active?: boolean
}) {
  const accentClass = accent === 'cyan' ? 'text-primary' : accent === 'blue' ? 'text-icon-blue' : 'text-accent'
  return (
    <div className={`px-2.5 py-2 rounded-xl border transition-all ${
      active
        ? 'bg-background border-white/[0.06]'
        : 'bg-background border-white/[0.04]'
    }`}>
      <div className="flex items-center gap-1 mb-0.5">
        <span className={`shrink-0 ${accentClass}`}>{icon}</span>
        <span className="text-[9px] text-muted-foreground uppercase tracking-wider font-semibold">{label}</span>
      </div>
      <p className="text-xs font-bold text-white font-mono truncate">{value}</p>
    </div>
  )
}

function DetailMeta({
  icon, label, value, warning
}: {
  icon: React.ReactNode
  label: string
  value: string
  warning?: boolean
}) {
  return (
    <div className="flex items-center gap-3 py-2 px-2 -mx-2 rounded-lg hover:bg-white/[0.01] transition-colors group">
      <span className={`shrink-0 ${warning ? 'text-red-400' : 'text-muted-foreground'}`}>{icon}</span>
      <div className="min-w-0 flex-1">
        <span className="text-[9px] text-muted-foreground uppercase tracking-wider font-semibold block">{label}</span>
        <p
          className={`text-[11px] truncate font-mono ${
            warning ? 'text-red-400' : 'text-muted-foreground'
          }`}
          title={value}
        >
          {value}
        </p>
      </div>
    </div>
  )
}

export default DownloadDetailPanel
