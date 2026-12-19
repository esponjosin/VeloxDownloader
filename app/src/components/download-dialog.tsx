"use client"

import type React from "react"
import { useState, useEffect, useCallback } from "react"
import { Button } from "./ui/button"
import { Input } from "./ui/input"
import { Textarea } from "./ui/textarea"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog"
import { Clipboard, Link2, FolderOpen, ArrowRight, ArrowLeft, Zap, CheckCircle2, AlertCircle, List } from "lucide-react"
import { useTranslation } from "react-i18next"
import { invoke } from "@tauri-apps/api/core"

interface DownloadDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSubmit: (url: string) => Promise<{
    code: number;
    message: string;
  } | undefined>
  onBatchSubmit?: (urls: string[]) => Promise<void>
  onOptionsSubmit: (path: string, filename: string, chunks?: number, maxSpeed?: number) => Promise<void>
  initialFilename?: string
}

type DialogStep = 'url' | 'options'

export function DownloadDialog({ open, onOpenChange, onSubmit, onBatchSubmit, onOptionsSubmit, initialFilename }: DownloadDialogProps) {
  const [step, setStep] = useState<DialogStep>('url')
  const [url, setUrl] = useState("")
  const [batchUrls, setBatchUrls] = useState<string[]>([])
  const [filename, setFilename] = useState(initialFilename || "")
  const [filenameError, setFilenameError] = useState<string | null>(null)
  const [savePath, setSavePath] = useState("")
  const [clipboardChecked, setClipboardChecked] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(false)
  const { t } = useTranslation()

  // Detect URL in clipboard when dialog opens
  useEffect(() => {
    if (open && !clipboardChecked) {
      setClipboardChecked(true)

      const checkClipboard = async () => {
        try {
          const text = await navigator.clipboard.readText()
          const lines = text.split('\n').map(l => l.trim()).filter(l => l.startsWith("http://") || l.startsWith("https://"))
          if (lines.length > 1) {
            setBatchUrls(lines)
          } else if (lines.length === 1) {
            setUrl(lines[0])
          }
        } catch (err) {
          console.log("Could not access clipboard:", err)
        }
      }

      checkClipboard()
    }
    setErrorMessage('')

    // Reset when closed
    if (!open) {
      setUrl("")
      setBatchUrls([])
      setFilename(initialFilename || "")
      setFilenameError(null)
      setSavePath("")
      setStep('url')
      setClipboardChecked(false)
      setErrorMessage('')
    }
  }, [open, clipboardChecked, initialFilename])

  const handleUrlSubmit = async (e: React.FormEvent) => {
    setErrorMessage('')
    setIsLoading(true)
    e.preventDefault()

    // Batch submit
    if (batchUrls.length > 1) {
      try {
        await onBatchSubmit?.(batchUrls)
        setBatchUrls([])
        onOpenChange(false)
      } catch (err) {
        setErrorMessage(t('downloadDialog.invalidUrl'))
        console.error('Batch submit failed:', err)
      }
      setIsLoading(false)
      return
    }

    // Single URL
    if (url.trim()) {
      const valid = await onSubmit(url.trim())
      setIsLoading(false)
      if (valid !== undefined) {
        setErrorMessage(t('downloadDialog.invalidUrl'))
      } else {
        // Extract filename from URL
        const extractedFilename = url.split('/').pop()?.split('?')[0] || 'download'
        setFilename(extractedFilename)
        setStep('options')
      }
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

  const handleOptionsSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setIsLoading(true)
    try {
      // Pass 0 for optional parameters (use defaults)
      await onOptionsSubmit(savePath, filename, 0, 0)
      setUrl("")
      setFilename("")
      setSavePath("")
      setStep('url')
      onOpenChange(false)
    } catch (error) {
      console.error('Failed to submit options:', error)
    }
    setIsLoading(false)
  }

  const handlePasteFromClipboard = async () => {
    try {
      const text = await navigator.clipboard.readText()
      const lines = text.split('\n').map(l => l.trim()).filter(l => l.startsWith("http://") || l.startsWith("https://"))
      if (lines.length > 1) {
        setBatchUrls(lines)
      } else {
        setUrl(text)
      }
    } catch (err) {
      console.log("Could not access clipboard:", err)
    }
  }

  const handleBack = () => {
    setStep('url')
    setErrorMessage('')
  }

  const isValidUrl = (text: string) => {
    return text.startsWith("http://") || text.startsWith("https://")
  }

  const handleBatchUrlChange = useCallback((value: string) => {
    const lines = value.split('\n').map(l => l.trim()).filter(l => l.startsWith("http://") || l.startsWith("https://"))
    if (lines.length > 0) {
      setBatchUrls(lines)
    } else {
      setBatchUrls([])
    }
  }, [])

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] max-w-[95vw] bg-card text-foreground border-border/50 rounded-2xl overflow-hidden p-0 shadow-2xl shadow-primary/10">
        {/* Progress indicator */}
        <div className="relative h-1.5 bg-background overflow-hidden">
          <div className={`absolute inset-y-0 left-0 transition-all duration-500 ease-out ${step === 'url' ? 'w-1/2' : 'w-full'} bg-primary/60`} />
        </div>

        {step === 'url' ? (
          <form onSubmit={handleUrlSubmit} className="p-6 overflow-hidden">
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

            <div className="space-y-5 overflow-hidden">
              {batchUrls.length > 1 ? (
                <div className="group">
                  <label className="text-xs text-muted-foreground mb-2 flex items-center gap-2">
                    <List className="h-3 w-3" />
                    {t('downloadDialog.urlsDetected', { count: batchUrls.length })}
                  </label>
                  <Textarea
                    value={batchUrls.join('\n')}
                    onChange={(e) => handleBatchUrlChange(e.target.value)}
                    className="bg-background/80 border-border/50 text-foreground font-mono text-xs h-32 focus:ring-2 focus:ring-primary/50 transition-all w-full rounded-lg"
                    autoFocus
                  />
                  <p className="text-xs text-muted-foreground mt-1.5">
                    {t('downloadDialog.batchHint', { count: batchUrls.length })}
                  </p>
                </div>
              ) : (
                <div className="group">
                  <label className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">{t('downloadDialog.fileUrl')}</label>
                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 min-w-0">
                      <Link2 className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground z-10 group-hover:text-icon-cyan transition-colors" />
                      <Input
                        id="url"
                        placeholder={t('downloadDialog.urlPlaceholder')}
                        value={url}
                        onChange={(e) => setUrl(e.target.value)}
                        className="col-span-3 bg-background/80 border-border/50 text-foreground pl-11 pr-10 h-12 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all w-full rounded-lg"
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
                    >
                      <Clipboard className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              )}

              {errorMessage && (
                <div className="flex items-center gap-2.5 text-sm text-destructive bg-destructive/10 px-4 py-3 rounded-lg border border-destructive/20 animate-shake">
                  <AlertCircle className="h-5 w-5 flex-shrink-0" />
                  <span className="truncate">{errorMessage}</span>
                </div>
              )}

              {/* URL preview (single URL mode only) */}
              {batchUrls.length <= 1 && url && isValidUrl(url) && !errorMessage && (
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
                disabled={isLoading || (batchUrls.length <= 1 && (!url.trim() || !isValidUrl(url)))}
                className="bg-gradient-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-primary-foreground gap-2 rounded-lg shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
              >
                {isLoading ? (
                  <span className="flex items-center gap-2">
                    <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                    {t('downloadDialog.validating')}
                  </span>
                ) : batchUrls.length > 1 ? (
                  <>
                    <List className="h-4 w-4" />
                    {t('downloadDialog.downloadCount', { count: batchUrls.length })}
                    <ArrowRight className="h-4 w-4" />
                  </>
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
          <form onSubmit={handleOptionsSubmit} className="p-6 overflow-hidden">
            <DialogHeader className="mb-5">
              <div className="flex items-center gap-4 mb-3">
                <div className="relative">
                  <div className="w-12 h-12 rounded-xl bg-gradient-to-br from-primary to-icon-cyan flex items-center justify-center shadow-lg shadow-primary/20">
                    <Zap className="h-6 w-6 text-white" />
                  </div>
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
                <label className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">{t('downloadDialog.fileName')}</label>
                <Input
                  id="filename"
                  placeholder={t('downloadDialog.filenamePlaceholder')}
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
                <label className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">{t('downloadDialog.destinationFolder')}</label>
                <div className="flex items-center gap-2">
                  <Input
                    id="savePath"
                    placeholder={t('downloadDialog.folderPlaceholder')}
                    value={savePath}
                    onChange={(e) => setSavePath(e.target.value)}
                    className="bg-background/80 border-border/50 text-foreground flex-1 h-12 focus:ring-2 focus:ring-primary/50 focus:border-primary/50 transition-all min-w-0 rounded-lg"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleSelectFolder}
                    className="h-12 px-3 bg-secondary/50 border-border/50 hover:bg-muted flex-shrink-0 rounded-lg"
                    title={t('downloadOptions.selectFolder')}
                  >
                    <FolderOpen className="h-4 w-4 text-muted-foreground" />
                  </Button>
                </div>
              </div>
            </div>

            <DialogFooter className="mt-6 gap-2 flex-shrink-0">
              <Button
                type="button"
                variant="outline"
                onClick={handleBack}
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
