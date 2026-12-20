import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { ChevronDown, Loader2, Minus, X } from 'lucide-react'
import { WelcomeScreen } from './screens/WelcomeScreen'
import { WorkingScreen } from './screens/WorkingScreen'
import { DoneScreen } from './screens/DoneScreen'
import { ErrorScreen } from './screens/ErrorScreen'
import { UpToDateScreen } from './screens/UpToDateScreen'
import { UninstallConfirmScreen } from './screens/UninstallConfirmScreen'

type Screen = 'loading' | 'welcome' | 'working' | 'done' | 'error' | 'upToDate' | 'uninstallConfirm'
type RetryKind = 'state' | 'install' | 'update' | 'uninstall'

interface StateInfo {
  installed_version: string
  latest_version: string
  mode: 'install' | 'update' | 'uninstall' | 'up-to-date'
  notes: string
  auto_start: boolean
  no_rounded: boolean
}

interface FlowOutcome {
  success: boolean
  launched: boolean
  up_to_date: boolean
  version?: string
}

interface Progress {
  phase: string
  percent: number
  bytes_done: number
  bytes_total: number
}

const initialProgress: Progress = {
  phase: 'checking',
  percent: 0,
  bytes_done: 0,
  bytes_total: 0,
}

export default function App() {
  const { t, i18n } = useTranslation()
  const [screen, setScreen] = useState<Screen>('loading')
  const [state, setState] = useState<StateInfo | null>(null)
  const [error, setError] = useState('')
  const [logs, setLogs] = useState<string[]>([])
  const [progress, setProgress] = useState<Progress>(initialProgress)
  const [cancelling, setCancelling] = useState(false)
  const [copied, setCopied] = useState(false)
  const [createDesktop, setCreateDesktop] = useState(true)
  const [launchAfter, setLaunchAfter] = useState(true)
  const [deleteData, setDeleteData] = useState(false)
  const [doneInfo, setDoneInfo] = useState<{ version: string; isUpdate: boolean }>({
    version: '',
    isUpdate: false,
  })
  const retryRef = useRef<RetryKind>('state')
  const startUpdateRef = useRef<() => void>(() => {})

  const closeWindow = useCallback(() => {
    getCurrentWindow().close().catch(() => {})
  }, [])

  // Dev-only screen override for visually checking every installer screen.
  const applyDevScreen = useCallback((name: string) => {
    const base: StateInfo = {
      installed_version: __APP_VERSION__,
      latest_version: __APP_VERSION__,
      mode: 'install',
      notes: '',
      auto_start: false,
      no_rounded: false,
    }
    setCancelling(false)
    setError('')
    switch (name) {
      case 'welcome':
        setState({ ...base, mode: 'install' })
        setScreen('welcome')
        break
      case 'welcome-update':
        setState({ ...base, mode: 'update', installed_version: '0.3.0' })
        setScreen('welcome')
        break
      case 'working':
        setState(base)
        setProgress({ phase: 'downloading', percent: 62, bytes_done: 65011712, bytes_total: 104857600 })
        setScreen('working')
        break
      case 'working-installing':
        setState(base)
        setProgress({ phase: 'installing', percent: 84, bytes_done: 0, bytes_total: 0 })
        setScreen('working')
        break
      case 'done':
        setState(base)
        setDoneInfo({ version: __APP_VERSION__, isUpdate: false })
        setScreen('done')
        break
      case 'done-update':
        setState({ ...base, mode: 'update' })
        setDoneInfo({ version: __APP_VERSION__, isUpdate: true })
        setScreen('done')
        break
      case 'error':
        setState(base)
        setError('Network request failed: could not download the release manifest (mock error).')
        setLogs([
          '[mock] Checking latest version...',
          '[mock] GET https://github.com/.../manifest.json',
          '[mock] Request failed with status 503',
        ])
        setScreen('error')
        break
      case 'up-to-date':
        setState({ ...base, mode: 'up-to-date' })
        setScreen('upToDate')
        break
      case 'uninstall':
        setState({ ...base, mode: 'uninstall' })
        setDeleteData(false)
        setScreen('uninstallConfirm')
        break
      case 'loading':
        setState(null)
        setScreen('loading')
        break
      default:
        setState({ ...base, mode: 'install' })
        setScreen('welcome')
    }
  }, [])

  const handleOutcome = useCallback(
    (outcome: FlowOutcome, isUpdateFlow: boolean) => {
      if (outcome.launched) {
        closeWindow()
        return
      }
      if (outcome.up_to_date) {
        setScreen('upToDate')
        return
      }
      setDoneInfo({
        version: outcome.version || state?.latest_version || '',
        isUpdate: isUpdateFlow || state?.mode === 'update',
      })
      setScreen('done')
    },
    [closeWindow, state]
  )

  const fail = useCallback(
    (err: unknown, kind: RetryKind) => {
      const message = String(err)
      if (message.toLowerCase().includes('cancelled')) {
        setCancelling(false)
        retryRef.current = 'state'
        // Refresh state without using stale closures.
        invoke<StateInfo>('get_state')
          .then((info) => {
            setState(info)
            setScreen(info.mode === 'up-to-date' ? 'upToDate' : 'welcome')
          })
          .catch(() => {
            setState((prev) => {
              if (prev) setScreen(prev.mode === 'up-to-date' ? 'upToDate' : 'welcome')
              return prev
            })
          })
        return
      }
      retryRef.current = kind
      setError(message)
      setCancelling(false)
      setScreen('error')
    },
    []
  )

  const startInstall = useCallback(async () => {
    retryRef.current = 'install'
    setLogs([])
    setProgress(initialProgress)
    setCancelling(false)
    setScreen('working')
    try {
      const outcome = await invoke<FlowOutcome>('start_install', {
        opts: {
          create_desktop_shortcut: createDesktop,
          launch_after: launchAfter,
        },
      })
      handleOutcome(outcome, false)
    } catch (err) {
      fail(err, 'install')
    }
  }, [createDesktop, launchAfter, handleOutcome, fail])

  const startUpdate = useCallback(async () => {
    retryRef.current = 'update'
    setLogs([])
    setProgress(initialProgress)
    setCancelling(false)
    setScreen('working')
    try {
      const outcome = await invoke<FlowOutcome>('start_update')
      handleOutcome(outcome, true)
    } catch (err) {
      fail(err, 'update')
    }
  }, [handleOutcome, fail])

  startUpdateRef.current = startUpdate

  const startUninstall = useCallback(async () => {
    retryRef.current = 'uninstall'
    setLogs([])
    setProgress({ ...initialProgress, phase: 'uninstalling' })
    setCancelling(false)
    setScreen('working')
    try {
      await invoke<FlowOutcome>('start_uninstall', { opts: { delete_data: deleteData } })
      closeWindow()
    } catch (err) {
      fail(err, 'uninstall')
    }
  }, [deleteData, closeWindow, fail])

  const loadState = useCallback(async () => {
    setScreen('loading')
    setError('')
    try {
      const info = await invoke<StateInfo>('get_state')
      setState(info)
      if (info.mode === 'up-to-date') setScreen('upToDate')
      else if (info.mode === 'uninstall') setScreen('uninstallConfirm')
      else if (info.auto_start) setScreen('loading')
      else setScreen('welcome')
    } catch (err) {
      retryRef.current = 'state'
      setError(String(err))
      setScreen('error')
    }
  }, [])

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      getCurrentWindow().show().catch(() => {})
    })
    return () => cancelAnimationFrame(raf)
  }, [])

  useEffect(() => {
    let active = true
    const cleanup: Array<() => void> = []
    const setup = async () => {
      try {
        const unlistenProgress = await listen<Progress>('progress', (event) => {
          const payload = event.payload
          setProgress((prev) => ({
            phase: payload.phase || prev.phase,
            percent: payload.percent ?? prev.percent,
            bytes_done: payload.bytes_done ?? prev.bytes_done,
            bytes_total: payload.bytes_total || prev.bytes_total,
          }))
        })
        const unlistenLog = await listen<string>('log', (event) => {
          setLogs((prev) => [...prev.slice(-299), event.payload])
        })
        if (!active) {
          unlistenProgress()
          unlistenLog()
          return
        }
        cleanup.push(unlistenProgress, unlistenLog)
      } catch (err) {
        console.error('Failed to register listeners', err)
      }
    }
    setup()
    return () => {
      active = false
      cleanup.forEach((fn) => fn())
    }
  }, [])

  useEffect(() => {
    // In dev, `?screen=<name>` previews a specific screen without calling the backend.
    if (import.meta.env.DEV && new URLSearchParams(window.location.search).has('screen')) return
    loadState()
  }, [loadState])

  // Dev-only shortcuts: Ctrl+Shift+1..9/0 preview each installer screen.
  useEffect(() => {
    if (!import.meta.env.DEV) return
    const param = new URLSearchParams(window.location.search).get('screen')
    if (param) {
      applyDevScreen(param)
      return
    }
    const keyMap: Record<string, string> = {
      Digit1: 'welcome',
      Digit2: 'welcome-update',
      Digit3: 'working',
      Digit4: 'working-installing',
      Digit5: 'done',
      Digit6: 'done-update',
      Digit7: 'error',
      Digit8: 'up-to-date',
      Digit9: 'uninstall',
      Digit0: 'loading',
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.ctrlKey || !e.shiftKey) return
      const target = keyMap[e.code]
      if (!target) return
      e.preventDefault()
      applyDevScreen(target)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [applyDevScreen])

  // CLI --update launches straight into the update flow.
  useEffect(() => {
    if (screen === 'loading' && state?.auto_start) {
      startUpdateRef.current()
    }
  }, [screen, state])

  const handleCancel = useCallback(async () => {
    setCancelling(true)
    try {
      await invoke('cancel')
    } catch (err) {
      console.error('Cancel failed', err)
    }
  }, [])

  const handleLaunch = useCallback(async () => {
    try {
      await invoke('launch_app')
    } catch (err) {
      console.error('Launch failed', err)
    }
    closeWindow()
  }, [closeWindow])

  const handleRetry = useCallback(() => {
    const kind = retryRef.current
    if (kind === 'install') startInstall()
    else if (kind === 'update') startUpdate()
    else if (kind === 'uninstall') startUninstall()
    else loadState()
  }, [startInstall, startUpdate, startUninstall, loadState])

  const handleCopyLog = useCallback(async () => {
    let lines = logs
    if (lines.length === 0) {
      try {
        lines = await invoke<string[]>('get_logs')
      } catch {
        lines = []
      }
    }
    const text = [...lines, error ? `\n${error}` : ''].join('\n').trim()
    try {
      await navigator.clipboard.writeText(text)
    } catch {
      const textarea = document.createElement('textarea')
      textarea.value = text
      document.body.appendChild(textarea)
      textarea.select()
      document.execCommand('copy')
      textarea.remove()
    }
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }, [logs, error])

  const handleUninstallCancel = useCallback(() => {
    if (state?.mode === 'uninstall') closeWindow()
    else setScreen(state?.mode === 'up-to-date' ? 'upToDate' : 'welcome')
  }, [state, closeWindow])

  const noRounded = state?.no_rounded ?? false

  return (
    <div className={`app-shell ${noRounded ? 'no-rounded' : ''}`}>
      <header
        data-tauri-drag-region
        className="drag-region flex h-10 shrink-0 items-center justify-between border-b border-white/[0.06] bg-white/[0.015] px-4"
      >
        <div className="flex items-center gap-2" data-tauri-drag-region>
          <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border border-white/[0.06] bg-elevated shadow-[0_0_10px_rgba(0,229,255,0.18)]" data-tauri-drag-region>
            <img
              src="/icon.png"
              alt=""
              draggable={false}
              data-tauri-drag-region
              className="h-4 w-4 select-none"
            />
          </div>
          <div className="flex items-baseline gap-1.5" data-tauri-drag-region>
            <span className="text-[13px] font-bold tracking-tight text-white">Velox</span>
            <span className="text-[9px] font-semibold uppercase tracking-[0.18em] text-primary/80">Setup</span>
          </div>
        </div>

        <div className="no-drag flex items-center gap-1.5">
          <div className="relative">
            <select
              aria-label={t('header.language')}
              value={i18n.language.startsWith('es') ? 'es' : 'en'}
              onChange={(e) => i18n.changeLanguage(e.target.value)}
              className="peer h-7 cursor-pointer appearance-none rounded-lg border border-white/[0.07] bg-black/40 pl-2.5 pr-6 text-[10px] font-medium text-muted-foreground outline-none transition-all duration-200 hover:border-white/[0.15] hover:text-white focus-visible:border-primary/40 focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background"
            >
              <option value="en">English</option>
              <option value="es">Español</option>
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground transition-colors peer-hover:text-white" />
          </div>
          <button
            type="button"
            onClick={() => getCurrentWindow().minimize().catch(() => {})}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-all duration-200 hover:bg-white/[0.06] hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95"
            aria-label={t('header.minimize')}
            title={t('header.minimize')}
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={closeWindow}
            className="flex h-7 w-7 items-center justify-center rounded-lg text-muted-foreground transition-all duration-200 hover:bg-destructive/80 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-destructive focus-visible:ring-offset-2 focus-visible:ring-offset-background active:scale-95"
            aria-label={t('header.close')}
            title={t('header.close')}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </header>

      <main className="relative min-h-0 flex-1 overflow-hidden">
        {screen === 'loading' && (
          <div className="flex h-full flex-col items-center justify-center gap-3 text-muted-foreground">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-[11px]">{t('common.loading')}</span>
          </div>
        )}

        {screen === 'welcome' && state && (
          <WelcomeScreen
            mode={state.mode === 'update' ? 'update' : 'install'}
            version={state.latest_version}
            createDesktop={createDesktop}
            launchAfter={launchAfter}
            onChangeCreateDesktop={setCreateDesktop}
            onChangeLaunchAfter={setLaunchAfter}
            onInstall={startInstall}
          />
        )}

        {screen === 'working' && (
          <WorkingScreen
            phase={progress.phase}
            percent={progress.percent}
            bytesDone={progress.bytes_done}
            bytesTotal={progress.bytes_total}
            cancelling={cancelling}
            onCancel={handleCancel}
          />
        )}

        {screen === 'done' && (
          <DoneScreen
            version={doneInfo.version}
            isUpdate={doneInfo.isUpdate}
            onOpen={handleLaunch}
            onClose={closeWindow}
          />
        )}

        {screen === 'error' && (
          <ErrorScreen
            message={error}
            logs={logs}
            copied={copied}
            onRetry={handleRetry}
            onCopyLog={handleCopyLog}
            onClose={closeWindow}
          />
        )}

        {screen === 'upToDate' && state && (
          <UpToDateScreen
            version={state.installed_version || state.latest_version}
            onOpen={handleLaunch}
            onUninstall={() => {
              setDeleteData(false)
              setScreen('uninstallConfirm')
            }}
          />
        )}

        {screen === 'uninstallConfirm' && (
          <UninstallConfirmScreen
            deleteData={deleteData}
            onChangeDeleteData={setDeleteData}
            onConfirm={startUninstall}
            onCancel={handleUninstallCancel}
          />
        )}
      </main>
    </div>
  )
}
