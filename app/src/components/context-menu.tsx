"use client"

import React, { useEffect, useRef, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { Pause, Play, XCircle, Trash2, Copy, FolderOpen, Info } from 'lucide-react'
import type { FileItem } from '../lib/file-types'

export interface ContextMenuAction {
  label: string
  icon: React.ReactNode
  onClick: () => void
  variant?: 'default' | 'danger'
  disabled?: boolean
  dividerAfter?: boolean
}

interface ContextMenuProps {
  x: number
  y: number
  file: FileItem
  onClose: () => void
  onPause: (id: string) => void
  onResume: (id: string) => void
  onCancel: (id: string) => void
  onDelete: (id: string) => void
  onCopyUrl: (id: string) => void
  onOpenFolder: (id: string) => void
  onShowDetail: (id: string) => void
}

export function ContextMenu({
  x, y, file, onClose,
  onPause, onResume, onCancel, onDelete,
  onCopyUrl, onOpenFolder, onShowDetail,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null)
  const { t } = useTranslation()
  // Adjust position if menu overflows viewport
  const adjustedPosition = useCallback(() => {
    const menu = menuRef.current
    if (!menu) return { x, y }
    const rect = menu.getBoundingClientRect()
    const vw = window.innerWidth
    const vh = window.innerHeight
    let ax = x, ay = y
    if (x + rect.width > vw - 8) ax = vw - rect.width - 8
    if (y + rect.height > vh - 8) ay = vh - rect.height - 8
    if (ax < 8) ax = 8
    if (ay < 8) ay = 8
    return { x: ax, y: ay }
  }, [x, y])

  useEffect(() => {
    const menu = menuRef.current
    if (menu) {
      const pos = adjustedPosition()
      menu.style.left = `${pos.x}px`
      menu.style.top = `${pos.y}px`
    }
  }, [adjustedPosition])

  // Close on click outside or Escape
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose()
      }
    }
    const handleEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    // Use setTimeout to avoid the context menu event itself closing the menu
    const timer = setTimeout(() => {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleEscape)
    }, 10)
    return () => {
      clearTimeout(timer)
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [onClose])

  const isDownloading = file.status.toLowerCase() === 'downloading' || file.status.toLowerCase() === 'in progress'
  const isPaused = file.status.toLowerCase() === 'paused'
  const isCompleted = file.status.toLowerCase() === 'completed'
  const isPending = file.status.toLowerCase() === 'pending'

  const actions: ContextMenuAction[] = [
    // Show detail
    {
      label: t('contextMenu.detail'),
      icon: <Info className="h-3.5 w-3.5" />,
      onClick: () => { onShowDetail(file.id); onClose() },
      dividerAfter: true,
    },
    // Pause/Resume
    ...(isDownloading ? [{
      label: t('contextMenu.pause'),
      icon: <Pause className="h-3.5 w-3.5" />,
      onClick: () => { onPause(file.id); onClose() },
    }] : []),
    ...((isPaused || isPending) ? [{
      label: t('contextMenu.resume'),
      icon: <Play className="h-3.5 w-3.5" />,
      onClick: () => { onResume(file.id); onClose() },
    }] : []),
    // Cancel (only active/paused downloads)
    ...(!isCompleted ? [{
      label: t('contextMenu.cancel'),
      icon: <XCircle className="h-3.5 w-3.5" />,
      onClick: () => { onCancel(file.id); onClose() },
      dividerAfter: true,
    }] : [{ label: '', icon: null, onClick: () => { }, dividerAfter: true }]),
    // Copy URL
    {
      label: t('contextMenu.copyUrl'),
      icon: <Copy className="h-3.5 w-3.5" />,
      onClick: () => { onCopyUrl(file.id); onClose() },
    },
    // Open folder
    ...(isCompleted ? [{
      label: t('contextMenu.openFolder'),
      icon: <FolderOpen className="h-3.5 w-3.5" />,
      onClick: () => { onOpenFolder(file.id); onClose() },
    }] : []),
    // Delete
    {
      label: t('contextMenu.delete'),
      icon: <Trash2 className="h-3.5 w-3.5" />,
      onClick: () => { onDelete(file.id); onClose() },
      variant: 'danger' as const,
    },
  ].filter(a => a.label !== '') // Remove empty spacer entries

  return (
    <div
      ref={menuRef}
      className="fixed z-[9999] min-w-[180px] py-1.5 rounded-xl overflow-hidden animate-scale-in"
      style={{
        left: x,
        top: y,
        backdropFilter: 'blur(20px)',
        background: 'linear-gradient(135deg, rgba(30, 32, 38, 0.92) 0%, rgba(22, 24, 28, 0.96) 100%)',
        border: '1px solid rgba(255, 255, 255, 0.08)',
        boxShadow: '0 8px 32px rgba(0, 0, 0, 0.5), 0 0 0 1px rgba(41, 98, 255, 0.06)',
      }}
      onContextMenu={e => e.preventDefault()}
    >
      {/* Filename header */}
      <div className="px-3 py-1.5 border-b border-white/5">
        <p className="text-[11px] text-muted-foreground truncate max-w-[220px]">
          {file.filename}
        </p>
      </div>

      {/* Actions */}
      <div className="py-0.5">
        {actions.map((action, i) => (
          <React.Fragment key={i}>
            <button
              className={`w-full flex items-center gap-2.5 px-3 py-1.5 text-[13px] transition-all duration-100 ${action.variant === 'danger'
                ? 'text-red-400 hover:bg-red-500/10 hover:text-red-300'
                : 'text-foreground/90 hover:bg-primary/10 hover:text-white'
                } ${action.disabled ? 'opacity-40 pointer-events-none' : ''}`}
              onClick={action.onClick}
              disabled={action.disabled}
            >
              <span className={action.variant === 'danger' ? 'text-red-400' : 'text-muted-foreground'}>
                {action.icon}
              </span>
              {action.label}
            </button>
            {action.dividerAfter && (
              <div className="h-px bg-white/5 mx-2 my-0.5" />
            )}
          </React.Fragment>
        ))}
      </div>
    </div>
  )
}
