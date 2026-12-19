import { useTranslation } from 'react-i18next'
import { CheckCircle2, Trash2, Zap } from 'lucide-react'

interface UpToDateScreenProps {
  version: string
  onOpen: () => void
  onUninstall: () => void
}

export function UpToDateScreen({ version, onOpen, onUninstall }: UpToDateScreenProps) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-5 text-center animate-fade-in">
      <div className="relative mb-3">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-glow-cyan">
          <CheckCircle2 className="h-7 w-7 text-black" strokeWidth={2.5} />
        </div>
        <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-[#050609] bg-icon-green" />
      </div>
      <h2 className="text-base font-bold text-white">{t('upToDate.title')}</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('upToDate.subtitle', { version })}
      </p>
      <div className="mt-5 flex w-full max-w-[280px] flex-col gap-2">
        <button
          onClick={onOpen}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary to-accent py-2.5 text-sm font-bold text-black shadow-glow-cyan transition-transform hover:scale-[1.01] active:scale-[0.98]"
        >
          <Zap className="h-4 w-4" fill="currentColor" />
          {t('upToDate.open')}
        </button>
        <button
          onClick={onUninstall}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-white/[0.08] bg-white/[0.02] py-2 text-xs font-medium text-white/85 transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-white"
        >
          <Trash2 className="h-3.5 w-3.5" />
          {t('upToDate.uninstall')}
        </button>
      </div>
    </div>
  )
}
