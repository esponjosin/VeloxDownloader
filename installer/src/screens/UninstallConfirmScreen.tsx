import { useTranslation } from 'react-i18next'
import { AlertTriangle, Trash2 } from 'lucide-react'
import { Button } from '../components/Button'
import { CheckboxOption } from '../components/CheckboxOption'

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
        <CheckboxOption
          tone="destructive"
          label={t('uninstallConfirm.deleteData')}
          checked={deleteData}
          onChange={onChangeDeleteData}
        />
        <p className="mt-1.5 px-1 text-[10px] leading-snug text-muted-foreground">
          {t('uninstallConfirm.keepDataHint')}
        </p>
      </div>

      <div className="flex gap-2">
        <Button variant="secondary" size="lg" onClick={onCancel} className="flex-1">
          {t('uninstallConfirm.cancel')}
        </Button>
        <Button variant="destructive" size="lg" onClick={onConfirm} className="flex-1">
          <Trash2 className="h-4 w-4" />
          {t('uninstallConfirm.confirm')}
        </Button>
      </div>
    </div>
  )
}
