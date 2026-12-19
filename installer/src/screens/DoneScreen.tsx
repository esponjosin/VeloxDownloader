import { useTranslation } from 'react-i18next'
import { Check, Zap } from 'lucide-react'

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
      <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-glow-cyan">
        <Check className="h-7 w-7 text-black" strokeWidth={3} />
      </div>
      <h2 className="text-base font-bold text-white">
        {isUpdate ? t('done.updateTitle') : t('done.title')}
      </h2>
      <p className="mt-1 max-w-[340px] text-xs text-muted-foreground">
        {t(isUpdate ? 'done.updateSubtitle' : 'done.subtitle', { version })}
      </p>
      <div className="mt-5 flex w-full max-w-[280px] gap-2">
        <button
          onClick={onOpen}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary to-accent py-2.5 text-sm font-bold text-black shadow-glow-cyan transition-transform hover:scale-[1.01] active:scale-[0.98]"
        >
          <Zap className="h-4 w-4" fill="currentColor" />
          {t('done.open')}
        </button>
        <button
          onClick={onClose}
          className="flex-1 rounded-xl border border-white/[0.08] bg-white/[0.02] py-2.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/[0.06]"
        >
          {t('done.close')}
        </button>
      </div>
    </div>
  )
}
