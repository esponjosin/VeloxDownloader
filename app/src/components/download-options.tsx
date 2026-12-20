"use client"

import type React from "react"
import { useEffect, useState } from "react"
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
import { Folder, File, FolderOpen, AlertCircle } from "lucide-react"
import { useTranslation } from "react-i18next"
import { invoke } from "@tauri-apps/api/core"

interface DownloadOptionsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  url: string
  defaultPath: string
  defaultFilename: string
  onSubmit: (path: string, filename: string) => void
}

export function DownloadOptions({
  open,
  onOpenChange,
  url,
  defaultPath,
  defaultFilename,
  onSubmit,
}: DownloadOptionsDialogProps) {
  const [path, setPath] = useState(defaultPath)
  const [filename, setFilename] = useState(defaultFilename)
  const [filenameError, setFilenameError] = useState<string | null>(null)
  const { t } = useTranslation()

  // Update states when props change
  useEffect(() => {
    setFilename(defaultFilename)
  }, [defaultFilename, open])
  
  useEffect(() => {
    setPath(defaultPath)
  }, [defaultPath, open])

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    if (path.trim() && filename.trim()) {
      onSubmit(path.trim(), filename.trim())
    }
  }

  const handleSelectFolder = async () => {
    try {
      const selectedFolder: string = await invoke('pick_folder');
      setPath(selectedFolder);
    } catch (error) {
      console.error('Failed to pick folder:', error);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-[480px] bg-card text-foreground border-border/50 rounded-2xl overflow-hidden p-0 shadow-2xl shadow-primary/10">
        <form onSubmit={handleSubmit}>
          <div className="relative h-1.5 bg-background overflow-hidden">
            <div className="absolute inset-y-0 left-0 w-full bg-primary/60" />
          </div>

          <DialogHeader className="p-6 pb-0">
            <div className="flex items-center gap-4 mb-3">
              <div className="w-12 h-12 rounded-xl bg-primary/20 flex items-center justify-center">
                <Folder className="h-6 w-6 text-primary" />
              </div>
              <div className="min-w-0">
                <DialogTitle className="text-xl font-bold text-white">{t('downloadOptions.title')}</DialogTitle>
                <DialogDescription className="text-muted-foreground text-sm">
                  {t('downloadOptions.configureSave')}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="p-6 space-y-5">
            {/* URL display */}
            <div className="bg-gradient-to-br from-background/60 to-background/30 rounded-xl p-4 border border-icon-cyan/20 overflow-hidden">
              <div className="text-xs text-icon-cyan mb-2 flex items-center gap-1.5">
                <File className="h-3 w-3" />
                {t('downloadOptions.originalUrl')}
              </div>
              <div className="text-sm text-white truncate font-mono" title={url}>{url}</div>
            </div>

            {/* Filename input */}
            <div className="group">
              <label htmlFor="filename" className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">
                {t('downloadOptions.fileName')}
              </label>
              <Input
                id="filename"
                placeholder={t('downloadOptions.filenamePlaceholder')}
                value={filename}
                onChange={(e) => {
                  const val = e.target.value
                  setFilename(val)
                  const ILLEGAL_FILENAME_RE = /[\\/:*?"<>|]/
                  if (val && ILLEGAL_FILENAME_RE.test(val)) {
                    setFilenameError(t('downloadOptions.invalidFilenameChars'))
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

            {/* Path input */}
            <div className="group">
              <label htmlFor="path" className="text-xs text-muted-foreground mb-2 block group-hover:text-white transition-colors">
                {t('downloadOptions.destinationFolder')}
              </label>
              <div className="flex items-center gap-2">
                <Input
                  id="path"
                  placeholder={t('downloadOptions.folderPlaceholder')}
                  value={path}
                  onChange={(e) => setPath(e.target.value)}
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
          </div>

          <DialogFooter className="p-6 pt-0 gap-2 flex-shrink-0">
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
              disabled={!path.trim() || !filename.trim() || !!filenameError}
              className="bg-gradient-to-r from-primary to-primary/90 hover:from-primary/90 hover:to-primary text-primary-foreground gap-2 rounded-lg shadow-lg shadow-primary/20 hover:shadow-primary/30 transition-all hover:scale-[1.02] active:scale-[0.98]"
            >
              <File className="h-4 w-4" />
              {t('downloadDialog.download')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}