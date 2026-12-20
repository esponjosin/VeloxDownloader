"use client"

import { useState } from "react"
import { useTranslation } from "react-i18next"
import { motion } from "motion/react"
import { AlertTriangle, Link, RefreshCw, ExternalLink, X, Clipboard } from "lucide-react"

interface LinkExpiredModalProps {
  taskId: string
  filename: string
  referrer: string
  errorMsg: string
  onAutoRecover: (taskId: string, referrer: string) => void
  onManualRecover: (taskId: string, newUrl: string) => void
  onDismiss: () => void
}

export function LinkExpiredModal({
  taskId,
  filename,
  referrer,
  errorMsg,
  onAutoRecover,
  onManualRecover,
  onDismiss,
}: LinkExpiredModalProps) {
  const { t } = useTranslation()
  const [newUrl, setNewUrl] = useState("")
  const [resuming, setResuming] = useState(false)
  const [error, setError] = useState("")

  const handleManual = async () => {
    const trimmed = newUrl.trim()
    if (!trimmed) {
      setError(t('linkExpired.invalidUrl'))
      return
    }
    try {
      new URL(trimmed)
    } catch {
      setError(t('linkExpired.invalidUrl'))
      return
    }
    setError("")
    setResuming(true)
    try {
      await onManualRecover(taskId, trimmed)
    } finally {
      setResuming(false)
    }
  }

  const handlePaste = async () => {
    try {
      const text = await navigator.clipboard.readText()
      setNewUrl(text)
      setError("")
    } catch {
      setError(t('linkExpired.clipboardError'))
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/85 backdrop-blur-lg"
      onClick={onDismiss}
    >
      <motion.div
        role="dialog"
        aria-modal="true"
        aria-label={t('linkExpired.title')}
        initial={{ opacity: 0, scale: 0.96, y: 10 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.14 } }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="relative w-[540px] max-w-[95vw] rounded-2xl border border-border/60 bg-card shadow-2xl shadow-black/50 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="relative z-10 flex items-start gap-4 px-6 pt-6 pb-4 border-b border-border/40">
          <div className="w-12 h-12 rounded-xl flex items-center justify-center shrink-0 bg-icon-purple/10 border border-icon-purple/20">
            <AlertTriangle className="h-6 w-6 text-icon-purple" />
          </div>
          <div className="flex-1 min-w-0">
            <h3 className="text-base font-bold text-white mb-0.5">{t('linkExpired.title')}</h3>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('linkExpired.description')}
            </p>
            <div className="mt-2 flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-icon-purple/10 border border-icon-purple/20 min-w-0 max-w-full">
              <span className="text-[10px] font-mono text-icon-purple/90 truncate">{filename}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={onDismiss}
            aria-label={t('downloadDialog.cancel')}
            className="text-muted-foreground hover:text-white hover:bg-muted/50 p-1.5 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Error detail */}
        <div className="relative z-10 px-6 py-3 bg-icon-purple/5 border-b border-border/30">
          <div className="flex items-center gap-2 text-[11px] text-icon-purple/80 font-mono">
            <span className="shrink-0 font-semibold uppercase tracking-wider text-[9px] text-icon-purple/60">{t('fileTable.status')}:</span>
            <span className="truncate">{errorMsg}</span>
          </div>
        </div>

        <div className="relative z-10 px-6 py-5 space-y-5">
          {/* Option 1: Auto-recover via browser extension */}
          {referrer && (
            <div className="group p-4 rounded-xl border border-primary/20 bg-gradient-to-br from-primary/8 to-transparent hover:border-primary/40 transition-all">
              <div className="flex items-start gap-3">
                <div className="w-8 h-8 rounded-lg bg-primary/20 border border-primary/30 flex items-center justify-center shrink-0 mt-0.5">
                  <RefreshCw className="h-4 w-4 text-icon-cyan" />
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="text-sm font-semibold text-white">{t('linkExpired.autoRecover')}</span>
                    <span className="px-1.5 py-0.5 text-[9px] font-bold uppercase rounded bg-icon-cyan/15 text-icon-cyan border border-icon-cyan/20 shrink-0">
                      {t('linkExpired.recommended')}
                    </span>
                  </div>
                  <p className="text-xs text-muted-foreground leading-relaxed mb-2">
                    {t('linkExpired.autoRecoverDesc')}
                  </p>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-muted-foreground bg-background/50 px-2 py-1 rounded border border-border/30 min-w-0 max-w-full overflow-hidden">
                    <ExternalLink className="h-3 w-3 shrink-0 text-primary/70" />
                    <span className="truncate">{t('linkExpired.sourcePage', { url: referrer })}</span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onAutoRecover(taskId, referrer)}
                className="mt-3 w-full flex items-center justify-center gap-2 py-2.5 rounded-lg bg-gradient-to-r from-primary to-icon-cyan hover:from-primary/90 hover:to-icon-cyan/90 text-primary-foreground text-sm font-semibold transition-all hover:scale-[1.01] active:scale-[0.99] shadow-lg shadow-primary/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-card"
              >
                <ExternalLink className="h-4 w-4" />
                {t('linkExpired.openSourcePage')}
              </button>
            </div>
          )}

          {/* Divider */}
          {referrer && <div className="flex items-center gap-3"><div className="flex-1 h-px bg-border/30" /><span className="text-[10px] text-muted-foreground uppercase tracking-wider">{t('linkExpired.or')}</span><div className="flex-1 h-px bg-border/30" /></div>}

          {/* Option 2: Manual URL paste */}
          <div className="space-y-2.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-background/50 border border-border/40 flex items-center justify-center shrink-0">
                <Link className="h-4 w-4 text-muted-foreground" />
              </div>
              <span className="text-sm font-semibold text-white">{t('linkExpired.manualUrl')}</span>
            </div>

            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type="text"
                  value={newUrl}
                  aria-label={t('linkExpired.manualUrl')}
                  onChange={(e) => { setNewUrl(e.target.value); setError("") }}
                  onKeyDown={(e) => { if (e.key === 'Enter') handleManual() }}
                  placeholder="https://..."
                  className="w-full bg-background border border-border/50 text-white rounded-lg px-3 py-2 text-xs outline-none focus:border-primary focus-visible:ring-2 focus-visible:ring-primary/40 transition-colors font-mono placeholder:text-muted-foreground/50 pr-20"
                />
                <button
                  type="button"
                  onClick={handlePaste}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1 px-2 py-1 rounded-md text-[10px] font-medium text-muted-foreground hover:text-white hover:bg-muted/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                >
                  <Clipboard className="h-3 w-3" />
                  {t('linkExpired.paste')}
                </button>
              </div>
            </div>

            {error && (
              <p role="alert" className="text-[11px] text-destructive flex items-center gap-1.5">
                <AlertTriangle className="h-3 w-3 shrink-0" />
                {error}
              </p>
            )}

            <button
              type="button"
              onClick={handleManual}
              disabled={resuming || !newUrl.trim()}
              className="w-full py-2.5 rounded-lg border border-border/50 hover:border-primary/40 bg-background/50 hover:bg-primary/5 text-white text-sm font-semibold transition-all disabled:opacity-40 disabled:cursor-not-allowed flex items-center justify-center gap-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              {resuming ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  {t('linkExpired.resuming')}
                </>
              ) : (
                <>
                  <Link className="h-4 w-4" />
                  {t('linkExpired.resumeWithNewLink')}
                </>
              )}
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="relative z-10 px-6 pb-5">
          <button
            type="button"
            onClick={onDismiss}
            className="text-xs text-muted-foreground hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md px-1 py-0.5"
          >
            {t('linkExpired.dismiss')}
          </button>
        </div>
      </motion.div>
    </motion.div>
  )
}
