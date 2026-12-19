import { useTranslation } from 'react-i18next'
import { AlertTriangle, Copy, RefreshCw, X } from 'lucide-react'

interface ErrorScreenProps {
  message: string
  logs: string[]
  copied: boolean
  onRetry: () => void
  onCopyLog: () => void
  onClose: () => void
}

export function ErrorScreen({
  message,
  logs,
  copied,
  onRetry,
  onCopyLog,
  onClose,
}: ErrorScreenProps) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-col px-5 py-4 animate-fade-in">
      <div className="flex items-start gap-3">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-destructive/25 bg-destructive/10">
          <AlertTriangle className="h-4.5 w-4.5 text-destructive" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-bold text-white">{t('error.title')}</h2>
          <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{t('error.subtitle')}</p>
        </div>
      </div>

      <div className="mt-3 min-h-0 flex-1 overflow-hidden rounded-xl border border-destructive/20 bg-destructive/[0.06] px-3 py-2">
        <p className="max-h-full overflow-y-auto break-words text-[11px] leading-relaxed text-red-200/90">
          {message}
        </p>
      </div>

      <details className="mt-2 shrink-0 rounded-lg border border-white/[0.05] bg-black/30 px-2.5 py-1.5 text-[10px] text-muted-foreground">
        <summary className="cursor-pointer select-none font-semibold uppercase tracking-wider text-muted-foreground/80">
          {t('error.details')}
        </summary>
        <pre className="mt-1.5 max-h-16 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug">
          {logs.length > 0 ? logs.slice(-60).join('\n') : message}
        </pre>
      </details>

      <div className="mt-3 flex shrink-0 items-center gap-2">
        <button
          onClick={onRetry}
          className="flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-primary to-accent py-2 text-xs font-bold text-black transition-transform hover:scale-[1.01] active:scale-[0.98]"
        >
          <RefreshCw className="h-3.5 w-3.5" />
          {t('error.retry')}
        </button>
        <button
          onClick={onCopyLog}
          className="flex items-center justify-center gap-1.5 rounded-xl border border-white/[0.08] bg-white/[0.02] px-3 py-2 text-xs font-medium text-white/85 transition-colors hover:bg-white/[0.06]"
        >
          <Copy className="h-3.5 w-3.5" />
          {copied ? t('error.copied') : t('error.copyLog')}
        </button>
        <button
          onClick={onClose}
          title={t('error.close')}
          className="flex h-8 w-8 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.02] text-muted-foreground transition-colors hover:bg-white/[0.06] hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  )
}
