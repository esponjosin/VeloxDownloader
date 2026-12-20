import { useTranslation } from 'react-i18next'
import { Check, Zap } from 'lucide-react'
import { Button } from '../components/Button'

interface DoneScreenProps {
  version: string
  isUpdate: boolean
  onOpen: () => void
  onClose: () => void
}

export function DoneScreen({ version, isUpdate, onOpen, onClose }: DoneScreenProps) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-col items-center justify-center px-6 py-5 text-center animate-fade-in">
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl border border-primary/25 bg-primary/15 text-primary shadow-[0_0_24px_rgba(0,229,255,0.14)]">
        <Check className="h-7 w-7" strokeWidth={3} />
      </div>
      <h2 className="text-base font-bold text-white">
        {isUpdate ? t('done.updateTitle') : t('done.title')}
      </h2>
      <p className="mt-1 max-w-[340px] text-xs text-muted-foreground">
        {t(isUpdate ? 'done.updateSubtitle' : 'done.subtitle', { version })}
      </p>
      <div className="mt-5 flex w-full max-w-[280px] gap-2">
        <Button size="lg" onClick={onOpen} className="flex-1">
          <Zap className="h-4 w-4" fill="currentColor" />
          {t('done.open')}
        </Button>
        <Button variant="secondary" size="lg" onClick={onClose} className="flex-1">
          {t('done.close')}
        </Button>
      </div>
    </div>
  )
}
