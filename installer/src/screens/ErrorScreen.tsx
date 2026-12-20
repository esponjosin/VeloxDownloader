import { useTranslation } from 'react-i18next'
import { AlertTriangle, ChevronDown, Copy, RefreshCw, X } from 'lucide-react'
import { Button } from '../components/Button'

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
    <div className="flex h-full flex-col px-6 py-4 animate-fade-in">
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

      <details className="group mt-2 shrink-0 rounded-xl border border-white/[0.05] bg-black/30 px-3 py-2 text-[10px] text-muted-foreground">
        <summary className="flex cursor-pointer select-none list-none items-center justify-between rounded-md font-semibold uppercase tracking-wider text-muted-foreground/80 transition-colors hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60">
          {t('error.details')}
          <ChevronDown className="details-chevron h-3 w-3 transition-transform duration-200" />
        </summary>
        <pre className="mt-2 max-h-16 overflow-auto whitespace-pre-wrap break-words font-mono text-[10px] leading-snug">
          {logs.length > 0 ? logs.slice(-60).join('\n') : message}
        </pre>
      </details>

      <div className="mt-3 flex shrink-0 items-center gap-2">
        <Button size="sm" onClick={onRetry} className="flex-1">
          <RefreshCw className="h-3.5 w-3.5" />
          {t('error.retry')}
        </Button>
        <Button variant="secondary" size="sm" onClick={onCopyLog}>
          <Copy className="h-3.5 w-3.5" />
          {copied ? t('error.copied') : t('error.copyLog')}
        </Button>
        <Button variant="secondary" size="icon" onClick={onClose} title={t('error.close')} aria-label={t('error.close')}>
          <X className="h-4 w-4" />
        </Button>
      </div>
    </div>
  )
}
