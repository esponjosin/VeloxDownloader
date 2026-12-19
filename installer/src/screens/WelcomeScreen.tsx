import { useTranslation } from 'react-i18next'
import { Zap } from 'lucide-react'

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
    <div className="flex h-full flex-col px-5 py-4 animate-fade-in">
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-accent shadow-glow-cyan">
          <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#030304" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
            <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8Z" />
          </svg>
        </div>
        <h2 className="text-base font-bold tracking-tight text-white">
          {isUpdate ? t('welcome.updateTitle') : t('welcome.title')}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {t(isUpdate ? 'welcome.updateSubtitle' : 'welcome.subtitle', { version })}
        </p>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-1.5">
        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.05] bg-card/70 px-3 py-2 transition-colors hover:border-primary/25 hover:bg-white/[0.03]">
          <input
            type="checkbox"
            checked={createDesktop}
            onChange={(e) => onChangeCreateDesktop(e.target.checked)}
            className="h-3.5 w-3.5 rounded"
          />
          <span className="text-xs font-medium text-white/90">{t('welcome.desktopShortcut')}</span>
        </label>
        <label className="flex cursor-pointer items-center gap-2.5 rounded-xl border border-white/[0.05] bg-card/70 px-3 py-2 transition-colors hover:border-primary/25 hover:bg-white/[0.03]">
          <input
            type="checkbox"
            checked={launchAfter}
            onChange={(e) => onChangeLaunchAfter(e.target.checked)}
            className="h-3.5 w-3.5 rounded"
          />
          <span className="text-xs font-medium text-white/90">{t('welcome.launchAfter')}</span>
        </label>
      </div>

      <button
        onClick={onInstall}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-primary to-accent py-2.5 text-sm font-bold text-black shadow-glow-cyan transition-transform duration-150 hover:scale-[1.01] active:scale-[0.98]"
      >
        <Zap className="h-4 w-4" fill="currentColor" />
        {isUpdate ? t('welcome.update') : t('welcome.install')}
      </button>
    </div>
  )
}
