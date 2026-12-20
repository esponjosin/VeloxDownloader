"use client"

import { useTranslation } from 'react-i18next'
import React, { useCallback, memo } from "react"
import { motion } from "motion/react"
import { Button } from "./ui/button"

import {
  Folder,
  CheckCircle,
  LoaderCircle,
  PauseCircle,
  AlertCircle,
  FileText,
  Image,
  Video,
  Music,
  FolderArchive
} from "lucide-react"

import { cn } from "../lib/utils"
import type { FilterType } from "../lib/file-types"

interface FilterSidebarProps {
  activeFilter: FilterType
  onFilterChange: (filter: FilterType) => void
}

type FilterItem = {
  id: string
  label: string
  icon: React.ComponentType<{
    className?: string
    style?: React.CSSProperties
  }>
  color: string
}

const FilterButton = memo(function FilterButton({
  filter,
  isActive,
  onClick
}: {
  filter: FilterItem
  isActive: boolean
  onClick: () => void
}) {
  const Icon = filter.icon

  return (
    <Button
      onClick={onClick}
      aria-pressed={isActive}
      className={cn(
        "w-full justify-start px-3 py-2.5 h-auto rounded-xl group border font-medium overflow-hidden relative",
        "transition-all duration-200 ease-out active:scale-[0.98] focus-visible:ring-offset-0",
        isActive
          ? "border-transparent bg-transparent text-white"
          /* Hover totalmente neutro: fondo blanco sutil y borde gris claro, sin rastro de turquesa */
          : "bg-zinc-950/50 border-white/[0.02] text-slate-200 hover:text-white hover:bg-white/[0.08] hover:border-white/15 hover:translate-x-[4px]"
      )}
      style={{
        contain: "layout style paint"
      }}
    >
      {isActive && (
        <motion.span
          layoutId="filter-active-bg"
          className="absolute inset-0 rounded-xl bg-primary/[0.12] border border-primary/25 shadow-[0_0_16px_rgba(0,229,255,0.08)]"
          transition={{ type: "spring", stiffness: 520, damping: 40, mass: 0.7 }}
        />
      )}

      {/* Modern Circular Icon Container */}
      <div
        className={cn(
          "w-8 h-8 rounded-lg flex items-center justify-center mr-3 shrink-0 relative z-10 transition-all duration-200",
          isActive
            ? "bg-primary/15 text-primary"
            : "bg-white/[0.04] text-slate-300 group-hover:bg-white/[0.1] group-hover:text-white"
        )}
      >
        <Icon
          className={cn(
            "h-4 w-4 transition-all duration-200",
            !isActive && "group-hover:scale-110"
          )}
        />
      </div>

      {/* Label and Active Status Glow */}
      <div className="relative z-10 flex flex-1 items-center justify-between min-w-0">
        <span
          className={cn(
            "text-xs leading-none tracking-[0.01em] font-medium transition-colors duration-200 flex-1 text-left",
            isActive ? "text-white font-semibold" : "text-slate-200 drop-shadow-sm group-hover:text-white"
          )}
        >
          {filter.label}
        </span>

        {/* Dynamic active status bubble dot */}
        <div
          className={cn(
            "ml-2 shrink-0 rounded-full transition-all duration-300",
            isActive
              ? "w-1.5 h-1.5 opacity-100 scale-100"
              : "w-0 h-0 opacity-0 scale-0",
            isActive && filter.color
          )}
        />
      </div>
    </Button>
  )
})

export function FilterSidebar({
  activeFilter,
  onFilterChange
}: FilterSidebarProps) {
  const { t } = useTranslation()

  const filters: FilterItem[] = [
    { id: "all", label: t('filter.allDownloads'), icon: Folder, color: "bg-primary" },
    { id: "completed", label: t('filter.completed'), icon: CheckCircle, color: "bg-icon-green" },
    { id: "in-progress", label: t('filter.inProgress'), icon: LoaderCircle, color: "bg-icon-blue" },
    { id: "paused", label: t('filter.paused'), icon: PauseCircle, color: "bg-icon-amber" },
    { id: "error", label: t('filter.error'), icon: AlertCircle, color: "bg-accent" },
  ]

  const typeFilters: FilterItem[] = [
    { id: "compressed", label: t('filter.compressed'), icon: FolderArchive, color: "bg-primary" },
    { id: "document", label: t('filter.documents'), icon: FileText, color: "bg-icon-blue" },
    { id: "image", label: t('filter.images'), icon: Image, color: "bg-icon-green" },
    { id: "video", label: t('filter.videos'), icon: Video, color: "bg-accent" },
    { id: "audio", label: t('filter.audio'), icon: Music, color: "bg-icon-amber" },
  ]

  const handleFilterClick = useCallback(
    (filterId: FilterType) => {
      onFilterChange(filterId)
    },
    [onFilterChange]
  )

  return (
    <div
      className="w-56 bg-background/40 border-r border-white/[0.04] flex flex-col shrink-0 overflow-hidden relative select-none"
      style={{
        contain: "layout"
      }}
    >
      {/* Background */}
      <div className="absolute inset-0 pointer-events-none" />

      {/* Header section */}
      <div className="p-4 border-b border-white/[0.04] flex-shrink-0 relative z-10">
        <h2 className="font-semibold text-white flex items-center gap-3">
          <div className="w-8 h-8 rounded-lg bg-white/[0.02] border border-white/[0.05] flex items-center justify-center">
            <Folder className="h-4 w-4 text-primary" />
          </div>

          <div className="flex flex-col leading-tight">
            <span className="text-xs font-bold text-white tracking-tight">
              {t('filter.filters')}
            </span>
            <span className="text-[9px] text-muted-foreground font-semibold uppercase tracking-wider">
              {t('filter.organizeDownloads')}
            </span>
          </div>
        </h2>
      </div>

      {/* Filters List Scroll */}
      <div className="flex-1 overflow-y-auto p-3 scrollbar-thin relative z-10 space-y-5">
        {/* Status Group */}
        <div>
          <h3 className="text-[9px] font-bold text-muted-foreground uppercase tracking-[0.2em] mb-2 px-2 flex items-center gap-1.5">
            <span className="w-1 h-1 rounded-full bg-primary" />
            {t('filter.status')}
          </h3>

          <ul className="space-y-1">
            {filters.map((filter) => (
              <li key={filter.id}>
                <FilterButton
                  filter={filter}
                  isActive={activeFilter === filter.id}
                  onClick={() => handleFilterClick(filter.id as FilterType)}
                />
              </li>
            ))}
          </ul>
        </div>

        {/* File Type Group */}
        <div>
          <h3 className="text-[9px] font-bold text-muted-foreground uppercase tracking-[0.2em] mb-2 px-2 flex items-center gap-1.5">
            <span className="w-1 h-1 rounded-full bg-accent" />
            {t('filter.fileType')}
          </h3>

          <ul className="space-y-1">
            {typeFilters.map((filter) => (
              <li key={filter.id}>
                <FilterButton
                  filter={filter}
                  isActive={activeFilter === filter.id}
                  onClick={() => handleFilterClick(filter.id as FilterType)}
                />
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Footer Branding */}
      <div className="p-3.5 border-t border-white/[0.04] bg-background/20 relative z-10">
        <div className="flex items-center justify-center gap-2 text-[12px]">
          <div className="w-1.5 h-1.5 rounded-full bg-primary shrink-0" />
          <span className="text-muted-foreground font-semibold">
            <span className="text-white">Velox Downloader</span>
          </span>
        </div>
      </div>
    </div>
  )
}