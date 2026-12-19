import { useTranslation } from 'react-i18next'
import { Loader2 } from 'lucide-react'
import { ProgressBar } from '../components/ProgressBar'

interface WorkingScreenProps {
  phase: string
  percent: number
  bytesDone: number
  bytesTotal: number
  cancelling: boolean
  onCancel: () => void
}

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)))
  const value = bytes / Math.pow(1024, index)
  return `${value >= 100 || index === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[index]}`
}

export function WorkingScreen({
  phase,
  percent,
  bytesDone,
  bytesTotal,
  cancelling,
  onCancel,
}: WorkingScreenProps) {
  const { t } = useTranslation()
  const phaseKey = `phases.${phase}`
  const label = t(phaseKey, { defaultValue: t('phases.installing') })

  return (
    <div className="flex h-full flex-col justify-between px-6 py-6 animate-fade-in">
      <div className="flex flex-col items-center text-center">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-2xl border border-primary/20 bg-primary/10">
          <Loader2 className="h-6 w-6 animate-spin text-primary" />
        </div>
        <div className="text-sm font-semibold text-white">{label}</div>
        {bytesTotal > 0 && phase === 'downloading' && (
          <div className="mt-1 text-[11px] font-mono text-muted-foreground">
            {t('working.bytes', { done: formatBytes(bytesDone), total: formatBytes(bytesTotal) })}
          </div>
        )}
      </div>

      <div>
        <ProgressBar percent={percent} />
        <div className="mt-2 flex items-center justify-between">
          <span className="text-[11px] text-muted-foreground">{label}</span>
          <span className="font-mono text-xs font-semibold text-primary">{Math.round(percent)}%</span>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          onClick={onCancel}
          disabled={cancelling}
          className="rounded-lg border border-white/[0.07] bg-white/[0.02] px-3.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-white/[0.12] hover:bg-white/[0.05] hover:text-white disabled:cursor-not-allowed disabled:opacity-50"
        >
          {cancelling ? t('working.cancelling') : t('working.cancel')}
        </button>
      </div>
    </div>
  )
}
