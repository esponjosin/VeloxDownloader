import { useTranslation } from 'react-i18next'
import { AlertTriangle, Trash2 } from 'lucide-react'

interface UninstallConfirmScreenProps {
  deleteData: boolean
  onChangeDeleteData: (value: boolean) => void
  onConfirm: () => void
  onCancel: () => void
}

export function UninstallConfirmScreen({
  deleteData,
  onChangeDeleteData,
  onConfirm,
  onCancel,
}: UninstallConfirmScreenProps) {
  const { t } = useTranslation()

  return (
    <div className="flex h-full flex-col justify-between px-6 py-5 animate-fade-in">
      <div className="flex flex-col items-center text-center">
        <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl border border-destructive/25 bg-destructive/10">
          <AlertTriangle className="h-6 w-6 text-destructive" />
        </div>
        <h2 className="text-base font-bold text-white">{t('uninstallConfirm.title')}</h2>
        <p className="mt-1 text-xs text-muted-foreground">{t('uninstallConfirm.subtitle')}</p>
      </div>

      <div>
        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.05] bg-card/70 px-3 py-2.5 transition-colors hover:border-destructive/30">
          <input
            type="checkbox"
            checked={deleteData}
            onChange={(e) => onChangeDeleteData(e.target.checked)}
            className="h-3.5 w-3.5 rounded"
          />
          <span className="text-xs font-medium text-white/90">{t('uninstallConfirm.deleteData')}</span>
        </label>
        <p className="mt-1.5 px-1 text-[10px] leading-snug text-muted-foreground">
          {t('uninstallConfirm.keepDataHint')}
        </p>
      </div>

      <div className="flex gap-2">
        <button
          onClick={onCancel}
          className="flex-1 rounded-xl border border-white/[0.08] bg-white/[0.02] py-2.5 text-sm font-medium text-white/85 transition-colors hover:bg-white/[0.06]"
        >
          {t('uninstallConfirm.cancel')}
        </button>
        <button
          onClick={onConfirm}
          className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-destructive py-2.5 text-sm font-bold text-white transition-transform hover:scale-[1.01] active:scale-[0.98]"
        >
          <Trash2 className="h-4 w-4" />
          {t('uninstallConfirm.confirm')}
        </button>
      </div>
    </div>
  )
}
