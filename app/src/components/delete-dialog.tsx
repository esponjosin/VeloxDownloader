"use client"

import { Button } from "./ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "./ui/dialog"
import { Trash2, FileX, AlertTriangle } from "lucide-react"
import { useTranslation } from "react-i18next"

interface DeleteConfirmModalProps {
  show: boolean
  onCancel: () => void
  onListOnly: () => void
  onDeleteAll: () => void
}

export function DeleteConfirmModal({ show, onCancel, onListOnly, onDeleteAll }: DeleteConfirmModalProps) {
  const { t } = useTranslation()
  return (
    <Dialog open={show} onOpenChange={(open) => !open && onCancel()}>
      <DialogContent className="sm:max-w-[420px] bg-card text-foreground border-border/50 rounded-2xl overflow-hidden p-0 shadow-2xl shadow-destructive/10">
        {/* Animated warning header */}
        <div className="relative bg-gradient-to-r from-destructive/20 via-destructive/10 to-transparent border-b border-destructive/20 px-6 py-5 overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-r from-destructive/5 to-transparent" />
          <div className="flex items-center gap-4 relative z-10">
            <div className="relative">
              <div className="w-12 h-12 rounded-xl bg-destructive/20 flex items-center justify-center">
                <AlertTriangle className="h-6 w-6 text-destructive" />
              </div>
              <div className="absolute -top-1 -right-1 w-3 h-3 bg-destructive rounded-full" />
            </div>
            <div>
              <DialogTitle className="text-lg font-bold text-white">{t('deleteDialog.confirmDeletion')}</DialogTitle>
              <DialogDescription className="text-sm text-muted-foreground">
                {t('deleteDialog.whatToDo')}
              </DialogDescription>
            </div>
          </div>
        </div>
        
        <div className="p-5 space-y-3">
          <Button 
            variant="outline" 
            onClick={onListOnly}
            className="w-full justify-start gap-4 h-auto py-4 px-4 bg-secondary/50 border-border/50 hover:bg-icon-cyan/10 hover:border-icon-cyan/30 hover:text-icon-cyan text-foreground transition-all group rounded-xl"
          >
            <div className="w-10 h-10 rounded-xl bg-icon-cyan/10 flex items-center justify-center group-hover:scale-110 transition-transform">
              <FileX className="h-5 w-5 text-icon-cyan" />
            </div>
            <div className="text-left flex-1">
              <div className="font-semibold group-hover:text-white">{t('deleteDialog.removeFromListOnly')}</div>
              <div className="text-xs text-muted-foreground group-hover:text-muted-foreground/80">El archivo se conservará en el disco</div>
            </div>
          </Button>
          
          <Button 
            variant="outline" 
            onClick={onDeleteAll}
            className="w-full justify-start gap-4 h-auto py-4 px-4 bg-secondary/50 border-border/50 hover:bg-destructive/20 hover:border-destructive/50 text-destructive hover:text-destructive transition-all group rounded-xl"
          >
            <div className="w-10 h-10 rounded-xl bg-destructive/10 flex items-center justify-center group-hover:scale-110 transition-transform">
              <Trash2 className="h-5 w-5" />
            </div>
            <div className="text-left flex-1">
              <div className="font-semibold group-hover:text-white">{t('deleteDialog.deleteFilesToo')}</div>
              <div className="text-xs text-muted-foreground/70 group-hover:text-destructive/80">El archivo se eliminará permanentemente</div>
            </div>
          </Button>
        </div>
        
        <div className="px-5 pb-5">
          <Button 
            variant="ghost" 
            onClick={onCancel}
            className="w-full bg-muted/50 hover:bg-muted hover:text-white text-foreground rounded-xl py-3 transition-all"
          >
            {t('downloadDialog.cancel')}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}