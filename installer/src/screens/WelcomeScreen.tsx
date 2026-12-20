import { useTranslation } from 'react-i18next'
import { Zap } from 'lucide-react'
import { Button } from '../components/Button'
import { CheckboxOption } from '../components/CheckboxOption'

interface WelcomeScreenProps {
  mode: 'install' | 'update'
  version: string
  createDesktop: boolean
  launchAfter: boolean
  onChangeCreateDesktop: (value: boolean) => void
  onChangeLaunchAfter: (value: boolean) => void
  onInstall: () => void
}

export function WelcomeScreen({
  mode,
  version,
  createDesktop,
  launchAfter,
  onChangeCreateDesktop,
  onChangeLaunchAfter,
  onInstall,
}: WelcomeScreenProps) {
  const { t } = useTranslation()
  const isUpdate = mode === 'update'

  return (
    <div className="flex h-full flex-col px-6 py-4 animate-fade-in">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <img
          src="/icon.png"
          alt=""
          draggable={false}
          className="mb-3 h-14 w-14 select-none"
        />
        <h2 className="text-base font-bold tracking-tight text-white">
          {isUpdate ? t('welcome.updateTitle') : t('welcome.title')}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(isUpdate ? 'welcome.updateSubtitle' : 'welcome.subtitle', { version })}
        </p>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-2">
        <CheckboxOption
          label={t('welcome.desktopShortcut')}
          checked={createDesktop}
          onChange={onChangeCreateDesktop}
        />
        <CheckboxOption
          label={t('welcome.launchAfter')}
          checked={launchAfter}
          onChange={onChangeLaunchAfter}
        />
      </div>

      <Button size="lg" onClick={onInstall} className="w-full">
        <Zap className="h-4 w-4" fill="currentColor" />
        {isUpdate ? t('welcome.update') : t('welcome.install')}
      </Button>
    </div>
  )
}
