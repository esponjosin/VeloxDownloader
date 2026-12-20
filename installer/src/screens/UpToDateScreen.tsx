import { useTranslation } from 'react-i18next'
import { CheckCircle2, Trash2, Zap } from 'lucide-react'
import { Button } from '../components/Button'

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
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/25 bg-primary/15 text-primary shadow-[0_0_24px_rgba(0,229,255,0.14)]">
          <CheckCircle2 className="h-7 w-7" strokeWidth={2.5} />
        </div>
        <span className="absolute -bottom-1 -right-1 h-3 w-3 rounded-full border-2 border-background bg-icon-green" />
      </div>
      <h2 className="text-base font-bold text-white">{t('upToDate.title')}</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        {t('upToDate.subtitle', { version })}
      </p>
      <div className="mt-5 flex w-full max-w-[280px] flex-col gap-2">
        <Button size="lg" onClick={onOpen} className="w-full">
          <Zap className="h-4 w-4" fill="currentColor" />
          {t('upToDate.open')}
        </Button>
        <Button variant="danger-outline" size="sm" onClick={onUninstall} className="w-full">
          <Trash2 className="h-3.5 w-3.5" />
          {t('upToDate.uninstall')}
        </Button>
      </div>
    </div>
  )
}
