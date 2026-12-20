"use client"

import { useState, useEffect, useRef } from "react"
import type React from "react"
import { AnimatePresence, motion } from "motion/react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import {
  Clipboard,
  Link2,
  FolderOpen,
  ArrowRight,
  ArrowLeft,
  Zap,
  CheckCircle2,
  AlertCircle,
  List,
  Trash2,
  Plus,
} from "lucide-react"
import { useTranslation } from "react-i18next"
import { invoke } from "@tauri-apps/api/core"

export interface DownloadDialogItem {
  id: string
  pendingId?: string
  url: string
  filename: string
  size?: number
  fromExtension?: boolean
  referrer?: string
  cookies?: string
  nameEdited?: boolean
}

interface DownloadDialogProps {
  open: boolean
  mode: 'single' | 'batch'
  onModeChange: (mode: 'single' | 'batch') => void
  onOpenChange: (open: boolean) => void
  items: DownloadDialogItem[]
  onChange: (items: DownloadDialogItem[]) => void
  onStart: (items: DownloadDialogItem[]) => Promise<void>
  onSingleStart: (url: string, path: string, filename: string, size: number) => Promise<void>
  defaultPath: string
}

const isValidUrl = (text: string) => {
  const trimmed = text.trim()
  return trimmed.startsWith("http://") || trimmed.startsWith("https://")
}

const deriveFilename = (url: string): string => {
  try {
    const parsed = new URL(url)
    const segment = parsed.pathname.split("/").filter(Boolean).pop() || ""
    if (!segment) return ""
    return decodeURIComponent(segment).replace(/[<>:"/\\|?*]/g, "_")
  } catch {
    return ""
  }
}

const formatMB = (size?: number) => (size && size > 0 ? (size / (1024 * 1024)).toFixed(2) : "")

const parseMB = (text: string): number | undefined => {
  const normalized = text.replace(",", ".").trim()
  if (!normalized) return undefined
  const value = Number(normalized)
  if (!Number.isFinite(value) || value < 0) return undefined
  return Math.round(value * 1024 * 1024)
}

function DialogItemRow({
  item,
  autoFocus,
  onChange,
  onRemove,
}: {
  item: DownloadDialogItem
  autoFocus?: boolean
  onChange: (item: DownloadDialogItem) => void
  onRemove: () => void
}) {
  const { t } = useTranslation()
  const [sizeText, setSizeText] = useState(formatMB(item.size))

  useEffect(() => {
    const parsed = parseMB(sizeText)
    if (parsed === item.size || (parsed === undefined && item.size === undefined)) return
    setSizeText(formatMB(item.size))
  }, [item.size])

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -8, transition: { duration: 0.14 } }}
      transition={{ duration: 0.2, ease: "easeOut" }}
      className="bg-background/50 border border-border/30 rounded-lg p-3 space-y-2 hover:border-border/60 transition-colors"
    >
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Link2 className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            value={item.url}
            onChange={(e) => onChange({ ...item, url: e.target.value })}
            aria-label={t('downloadDialog.fileUrl')}
            placeholder={t('downloadDialog.urlPlaceholder')}
            className="bg-background/80 border-border/50 text-foreground pl-9 h-9 text-xs font-mono focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all w-full rounded-md"
            autoFocus={autoFocus}
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={onRemove}
          className="h-9 w-9 p-0 bg-secondary/50 border-border/50 hover:bg-destructive/20 hover:border-destructive/50 hover:text-destructive rounded-lg transition-all flex-shrink-0"
          title={t('downloadDialog.remove')}
          aria-label={t('downloadDialog.remove')}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </Button>
      </div>
      <div className="flex items-center gap-2">
        <Input
          value={item.filename}
          onChange={(e) => onChange({ ...item, filename: e.target.value, nameEdited: true })}
          aria-label={t('downloadDialog.fileName')}
          placeholder={t('downloadDialog.filenamePlaceholder')}
          className="bg-background/80 border-border/50 text-foreground h-9 text-xs font-mono focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all flex-1 min-w-0 rounded-md"
        />
        <div className="relative w-28 flex-shrink-0">
          <Input
            value={sizeText}
            onChange={(e) => {
              const value = e.target.value
              setSizeText(value)
              onChange({ ...item, size: parseMB(value) })
            }}
            aria-label={t('downloadDialog.sizePlaceholder')}
            placeholder={t('downloadDialog.sizePlaceholder')}
            inputMode="decimal"
            className="bg-background/80 border-border/50 text-foreground h-9 text-xs font-mono pr-8 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all w-full rounded-md"
          />
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground pointer-events-none">MB</span>
        </div>
      </div>
    </motion.div>
  )
}

export function DownloadDialog({
  open,
  mode,
  onModeChange,
  onOpenChange,
  items,
  onChange,
  onStart,
  onSingleStart,
  defaultPath,
}: DownloadDialogProps) {
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const [newItemId, setNewItemId] = useState<string | null>(null)
  // Single-download flow state
  const [step, setStep] = useState<'url' | 'options'>('url')
  const [url, setUrl] = useState("")
  const [sizeValue, setSizeValue] = useState(0)
  const [filename, setFilename] = useState("")
  const [filenameError, setFilenameError] = useState<string | null>(null)
  const [savePath, setSavePath] = useState("")
  const { t } = useTranslation()

  const itemsRef = useRef(items)
  itemsRef.current = items

  const probeTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const probeSeq = useRef<Record<string, number>>({})

  // Invalidate in-flight probes and timers when the dialog closes or leaves batch mode.
  useEffect(() => {
    if (open && mode === 'batch') return
    Object.values(probeTimers.current).forEach(clearTimeout)
    probeTimers.current = {}
    const next: Record<string, number> = {}
    for (const key in probeSeq.current) next[key] = (probeSeq.current[key] || 0) + 1
    probeSeq.current = next
  }, [open, mode])

  // Reset state whenever the dialog opens or changes mode.
  useEffect(() => {
    if (!open) {
      setErrorMessage('')
      setIsLoading(false)
      setNewItemId(null)
      setStep('url')
      setUrl("")
      setSizeValue(0)
      setFilename("")
      setFilenameError(null)
      setSavePath("")
      return
    }
    setErrorMessage('')
    setIsLoading(false)
    setStep('url')
    setUrl("")
    setSizeValue(0)
    setFilename("")
    setFilenameError(null)
    setSavePath("")
  }, [open, mode])

  const scheduleProbe = (id: string, url: string) => {
    const existing = probeTimers.current[id]
    if (existing) clearTimeout(existing)
    if (!isValidUrl(url)) return
    probeTimers.current[id] = setTimeout(async () => {
      const seq = (probeSeq.current[id] || 0) + 1
      probeSeq.current[id] = seq
      try {
        const response = await invoke<{ filename?: string; size?: number }>('check_url', { url: url.trim() })
        if (probeSeq.current[id] !== seq) return
        const current = itemsRef.current.find((item) => item.id === id)
        if (!current || current.url !== url) return
        const updated: DownloadDialogItem = { ...current }
        if (response?.filename && (!updated.nameEdited || !updated.filename)) {
          updated.filename = response.filename
        }
        if (response?.size && response.size > 0) {
          updated.size = response.size
        }
        onChange(itemsRef.current.map((item) => (item.id === id ? updated : item)))
      } catch {
        // Probe failures are non-fatal; the backend will probe again on start.
      }
    }, 500)
  }

  // Suggest URLs from the clipboard when opening with empty input.
  useEffect(() => {
    if (!open) return
    let cancelled = false
    const fillFromClipboard = async () => {
      try {
        const text = await navigator.clipboard.readText()
        if (cancelled) return
        const urls = text
          .split('\n')
          .map((line) => line.trim())
          .filter((line) => line.startsWith("http://") || line.startsWith("https://"))
        if (urls.length === 0) return
        if (mode === 'single') {
          setUrl((prev) => prev || urls[0])
          return
        }
        const current = itemsRef.current
        if (current.length === 0 || !current.every((item) => !item.url.trim() && !item.filename.trim())) return
        const nextItems: DownloadDialogItem[] = urls.map((url, index) => ({
          id: current[index]?.id || crypto.randomUUID(),
          url,
          filename: deriveFilename(url),
          size: undefined,
          nameEdited: false,
        }))
        onChange(nextItems)
        nextItems.forEach((item) => scheduleProbe(item.id, item.url))
      } catch {
        // Clipboard access denied — user can paste manually.
      }
    }
    fillFromClipboard()
    return () => { cancelled = true }
  }, [open, mode])

  const handleItemChange = (updated: DownloadDialogItem) => {
    const previous = items.find((item) => item.id === updated.id)
    if (!previous) return
    let next = { ...updated }
    if (previous.url !== updated.url) {
      const previousAutoName = deriveFilename(previous.url)
      const shouldAutoName = !previous.nameEdited || !previous.filename || previous.filename === previousAutoName
      if (shouldAutoName) {
        next.filename = isValidUrl(updated.url) ? deriveFilename(updated.url) : ""
        next.nameEdited = false
      }
      next.size = undefined
      scheduleProbe(next.id, updated.url)
    }
    onChange(items.map((item) => (item.id === updated.id ? next : item)))
  }

  const handleAddItem = () => {
    const id = crypto.randomUUID()
    setNewItemId(id)
    onChange([...items, { id, url: "", filename: "", size: undefined }])
  }

  const handleRemoveItem = (id: string) => {
    onChange(items.filter((item) => item.id !== id))
  }

  const handleSwitchToBatch = () => {
    setErrorMessage('')
    if (items.length === 0) {
      onChange([{ id: crypto.randomUUID(), url: "", filename: "", size: undefined }])
    }
    onModeChange('batch')
  }

  const handleSwitchToSingle = () => {
    setErrorMessage('')
    onModeChange('single')
  }

  const hasInvalidUrl = items.some((item) => item.url.trim() && !isValidUrl(item.url))
  const validItems = items.filter((item) => isValidUrl(item.url))

  const handleStart = async () => {
    if (isLoading || validItems.length === 0 || hasInvalidUrl) return
    setErrorMessage('')
    setIsLoading(true)
    try {
      const payload = validItems.map((item) => {
        const trimmedUrl = item.url.trim()
        const name = (item.filename || deriveFilename(trimmedUrl) || 'download').trim() || 'download'
        return { ...item, url: trimmedUrl, filename: name }
      })
      await onStart(payload)
    } catch (error) {
      console.error('Batch submit failed:', error)
      setErrorMessage(t('downloadDialog.invalidUrl'))
    } finally {
      setIsLoading(false)
    }
  }

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      const lines = text
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.startsWith("http://") || line.startsWith("https://"))
      if (lines.length > 0) setUrl(lines[0])
    } catch {
      // Clipboard access denied
    }
  }

  const handleSingleUrlSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setErrorMessage('')
    if (!isValidUrl(url)) {
      setErrorMessage(t('downloadDialog.invalidUrl'))
      return
    }
    setIsLoading(true)
    try {
      const response = await invoke<{ code?: number; filename?: string; size?: number }>('check_url', { url: url.trim() })
      if (!response || (response.code !== 200 && response.code !== 206)) {
        setErrorMessage(t('downloadDialog.invalidUrl'))
        return
      }
      setFilename(response.filename || deriveFilename(url) || 'download')
      setSizeValue(response.size || 0)
      setStep('options')
    } catch (error) {
      console.error('Failed to validate URL:', error)
      setErrorMessage(t('downloadDialog.invalidUrl'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleSelectFolder = async () => {
    try {
      const selectedFolder: string = await invoke('pick_folder')
      setSavePath(selectedFolder)
    } catch (error) {
      console.error('Failed to pick folder:', error)
    }
  }

  const handleSingleOptionsSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!filename.trim() || filenameError) return
    setIsLoading(true)
    try {
      await onSingleStart(url.trim(), savePath.trim() || defaultPath, filename.trim(), sizeValue)
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to start download:', error)
      setErrorMessage(t('toast.downloadFailed'))
    } finally {
      setIsLoading(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[560px] max-w-[95vw] bg-card text-foreground border-border/50 rounded-2xl overflow-hidden p-0 shadow-2xl shadow-primary/10">
        <div className="relative h-1.5 bg-background overflow-hidden">
          <div className={`absolute inset-y-0 left-0 transition-all duration-500 ease-out ${mode === 'batch' || step === 'options' ? 'w-full' : 'w-1/2'} bg-primary/60`} />
        </div>

        {mode === 'batch' ? (
          <div className="p-6 overflow-hidden">
            <DialogHeader className="mb-5">
              <div className="flex items-center gap-4 mb-3">
                <div className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center">
                  <List className="h-6 w-6 text-primary" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-xl font-bold text-white">{t('downloadDialog.batchTitle')}</DialogTitle>
                  <DialogDescription className="text-muted-foreground text-sm">
                    {t('downloadDialog.batchDesc')}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-2 max-h-[340px] overflow-y-auto overflow-x-hidden pr-1">
              <AnimatePresence initial={false}>
                {items.map((item, index) => (
                  <DialogItemRow
                    key={item.id}
                    item={item}
                    autoFocus={item.id === newItemId || (items.length === 1 && !item.url && index === 0)}
                    onChange={handleItemChange}
                    onRemove={() => handleRemoveItem(item.id)}
                  />
                ))}
              </AnimatePresence>
            </div>

            <button
              type="button"
              onClick={handleAddItem}
              className="mt-3 w-full flex items-center justify-center gap-1.5 text-xs text-muted-foreground hover:text-icon-cyan border border-dashed border-border/50 hover:border-primary/40 rounded-lg py-2 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <Plus className="h-3.5 w-3.5" />
              {t('downloadDialog.addItem')}
            </button>

            <button
              type="button"
              onClick={handleSwitchToSingle}
              className="mt-2 mx-auto flex items-center gap-1.5 text-xs text-muted-foreground hover:text-icon-cyan transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md px-1"
            >
              <ArrowLeft className="h-3 w-3" />
              {t('downloadDialog.batchSingle')}
            </button>

            {hasInvalidUrl && !errorMessage && (
              <div role="alert" className="mt-3 flex items-center gap-2.5 text-sm text-destructive bg-destructive/10 px-4 py-3 rounded-lg border border-destructive/20">
                <AlertCircle className="h-5 w-5 flex-shrink-0" />
                <span className="truncate">{t('downloadDialog.invalidUrl')}</span>
              </div>
            )}

            {errorMessage && (
              <div role="alert" className="mt-3 flex items-center gap-2.5 text-sm text-destructive bg-destructive/10 px-4 py-3 rounded-lg border border-destructive/20 animate-shake">
                <AlertCircle className="h-5 w-5 flex-shrink-0" />
                <span className="truncate">{errorMessage}</span>
              </div>
            )}

            <DialogFooter className="mt-6 gap-2 flex-shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="bg-secondary/50 border-border/50 hover:bg-muted hover:border-primary/30 text-foreground rounded-lg transition-all"
              >
                {t('downloadDialog.cancel')}
              </Button>
              <Button
                type="button"
                onClick={handleStart}
                disabled={isLoading || validItems.length === 0 || hasInvalidUrl}
                className="bg-gradient-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-primary-foreground gap-2 rounded-lg shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {t('downloadDialog.starting')}
                  </span>
                ) : (
                  <>
                    <List className="h-4 w-4" />
                    {t('downloadDialog.batchStart')}
                  </>
                )}
              </Button>
            </DialogFooter>
          </div>
        ) : step === 'url' ? (
          <form onSubmit={handleSingleUrlSubmit} className="p-6 overflow-hidden">
            <DialogHeader className="mb-5">
              <div className="flex items-center gap-4 mb-3">
                <div className="relative">
                  <div className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center">
                    <Zap className="h-6 w-6 text-primary" />
                  </div>
                  <div className="absolute -bottom-1 -right-1 w-3.5 h-3.5 bg-icon-cyan rounded-full border-2 border-card" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-xl font-bold text-white">{t('downloadDialog.newDownload')}</DialogTitle>
                  <DialogDescription className="text-muted-foreground text-sm">
                    {t('downloadDialog.enterUrl')}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-3 overflow-hidden">
              <div className="group">
                <label htmlFor="single-url" className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">
                  {t('downloadDialog.fileUrl')}
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 min-w-0">
                    <Link2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10 group-hover:text-icon-cyan transition-colors" />
                    <Input
                      id="single-url"
                      value={url}
                      onChange={(e) => setUrl(e.target.value)}
                      placeholder={t('downloadDialog.urlPlaceholder')}
                      className="bg-background/80 border-border/50 text-foreground pl-11 pr-10 h-12 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all w-full rounded-lg"
                      autoFocus
                    />
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    onClick={handlePasteFromClipboard}
                    className="h-12 w-12 bg-secondary/50 border-border/50 hover:bg-primary/20 hover:border-primary/50 hover:text-icon-cyan transition-all rounded-lg flex-shrink-0"
                    title={t('downloadDialog.pasteFromClipboard')}
                    aria-label={t('downloadDialog.pasteFromClipboard')}
                  >
                    <Clipboard className="h-4 w-4" />
                  </Button>
                </div>
                <button
                  type="button"
                  onClick={handleSwitchToBatch}
                  className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground hover:text-icon-cyan transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md px-1 -ml-1"
                >
                  <List className="h-3 w-3" />
                  {t('downloadDialog.batchAdd')}
                </button>
              </div>

              {errorMessage && (
                <div role="alert" className="flex items-center gap-2.5 text-sm text-destructive bg-destructive/10 px-4 py-3 rounded-lg border border-destructive/20 animate-shake">
                  <AlertCircle className="h-5 w-5 flex-shrink-0" />
                  <span className="truncate">{errorMessage}</span>
                </div>
              )}

              {url && isValidUrl(url) && !errorMessage && (
                <div className="bg-gradient-to-br from-background/60 to-background/30 rounded-xl p-4 border border-icon-cyan/20 overflow-hidden">
                  <div className="text-xs text-icon-cyan mb-2 flex items-center gap-1.5">
                    <CheckCircle2 className="h-3 w-3" />
                    {t('downloadDialog.validUrl')}
                  </div>
                  <div className="text-sm text-white flex items-center gap-2 overflow-hidden">
                    <span className="truncate font-mono text-muted-foreground" title={url}>{url}</span>
                  </div>
                </div>
              )}
            </div>

            <DialogFooter className="mt-6 gap-2 flex-shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
                className="bg-secondary/50 border-border/50 hover:bg-muted hover:border-primary/30 text-foreground rounded-lg transition-all"
              >
                {t('downloadDialog.cancel')}
              </Button>
              <Button
                type="submit"
                disabled={isLoading || !url.trim() || !isValidUrl(url)}
                className="bg-gradient-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-primary-foreground gap-2 rounded-lg shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {t('downloadDialog.validating')}
                  </span>
                ) : (
                  <>
                    {t('downloadDialog.continue')}
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        ) : (
          <form onSubmit={handleSingleOptionsSubmit} className="p-6 overflow-hidden">
            <DialogHeader className="mb-5">
              <div className="flex items-center gap-4 mb-3">
                <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary to-icon-cyan flex items-center justify-center shadow-lg shadow-primary/20">
                  <Zap className="h-6 w-6 text-white" />
                </div>
                <div className="min-w-0">
                  <DialogTitle className="text-xl font-bold text-white">{t('downloadDialog.downloadOptions')}</DialogTitle>
                  <DialogDescription className="text-muted-foreground text-sm">
                    {t('downloadDialog.configureNameLocation')}
                  </DialogDescription>
                </div>
              </div>
            </DialogHeader>

            <div className="space-y-5 overflow-hidden">
              <div className="bg-gradient-to-br from-background/60 to-background/30 rounded-xl p-4 border border-border/30 overflow-hidden">
                <div className="text-xs text-muted-foreground mb-2 flex items-center gap-1.5">
                  <Link2 className="h-3 w-3" />
                  {t('downloadDialog.originalUrl')}
                </div>
                <div className="text-sm text-white truncate font-mono" title={url}>{url}</div>
              </div>

              <div className="group">
                <label htmlFor="single-filename" className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">
                  {t('downloadDialog.fileName')}
                </label>
                <Input
                  id="single-filename"
                  value={filename}
                  onChange={(e) => {
                    const val = e.target.value
                    setFilename(val)
                    if (val && /[\\/:*?"<>|]/.test(val)) {
                      setFilenameError(t('downloadDialog.invalidFilenameChars'))
                    } else {
                      setFilenameError(null)
                    }
                  }}
                  placeholder={t('downloadDialog.filenamePlaceholder')}
                  className="bg-background/80 border-border/50 text-foreground h-12 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all w-full rounded-lg"
                />
                {filenameError && (
                  <p className="text-destructive text-xs mt-1.5 flex items-center gap-1">
                    <AlertCircle className="h-3 w-3" />
                    {filenameError}
                  </p>
                )}
              </div>

              <div className="group">
                <label htmlFor="single-save-path" className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">
                  {t('downloadDialog.destinationFolder')}
                </label>
                <div className="flex items-center gap-2">
                  <Input
                    id="single-save-path"
                    value={savePath}
                    onChange={(e) => setSavePath(e.target.value)}
                    placeholder={t('downloadDialog.folderPlaceholder')}
                    className="bg-background/80 border-border/50 text-foreground flex-1 h-12 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all min-w-0 rounded-lg"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSelectFolder}
                    className="h-12 px-3 bg-secondary/50 border-border/50 hover:bg-muted flex-shrink-0 rounded-lg"
                    title={t('downloadOptions.selectFolder')}
                    aria-label={t('downloadOptions.selectFolder')}
                  >
                    <FolderOpen className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              </div>

              {errorMessage && (
                <div role="alert" className="flex items-center gap-2.5 text-sm text-destructive bg-destructive/10 px-4 py-3 rounded-lg border border-destructive/20 animate-shake">
                  <AlertCircle className="h-5 w-5 flex-shrink-0" />
                  <span className="truncate">{errorMessage}</span>
                </div>
              )}
            </div>

            <DialogFooter className="mt-6 gap-2 flex-shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={() => { setStep('url'); setErrorMessage('') }}
                className="bg-secondary/50 border-border/50 hover:bg-muted hover:border-primary/30 text-foreground gap-2 rounded-lg transition-all"
              >
                <ArrowLeft className="h-4 w-4" />
                {t('downloadDialog.back')}
              </Button>
              <Button
                type="submit"
                disabled={!filename.trim() || isLoading || !!filenameError}
                className="bg-gradient-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-primary-foreground gap-2 rounded-lg shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {t('downloadDialog.starting')}
                  </span>
                ) : (
                  <>
                    <Zap className="h-4 w-4" />
                    {t('downloadDialog.download')}
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  )
}
