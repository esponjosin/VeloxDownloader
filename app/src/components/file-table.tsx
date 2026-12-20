"use client"

import { useTranslation } from 'react-i18next'
import type React from "react"
import { useState, useEffect, useMemo } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "./ui/table"
import { ArrowDown, ArrowUp, Clock, File, FileArchive, FileText, FolderOpen, Image, Music, Video } from "lucide-react"
import { Checkbox } from "./ui/checkbox"
import type { FileItem } from "../lib/file-types"
import { formatDate, formatRemaining, formatSize, formatSpeed } from "../lib/formatters"

interface FileTableProps {
  files: FileItem[]
  selectedFiles: string[]
  onToggleSelect: (fileId: string) => void
  onSelectAll: (select: boolean) => void
  onDoubleClick?: (fileId: string) => void
  onContextMenu?: (e: React.MouseEvent, file: FileItem) => void
}

type SortColumn = keyof FileItem

interface ColumnWidth {
  width: number
  visible: boolean
}

export function FileTable({ files, selectedFiles, onToggleSelect, onSelectAll, onContextMenu, onDoubleClick }: FileTableProps) {
  const [sortColumn, setSortColumn] = useState<SortColumn>("added")
  const [sortDirection, setSortDirection] = useState<"asc" | "desc">("desc")
  const [columnWidths, setColumnWidths] = useState<Record<string, ColumnWidth>>({
    select: { width: 50, visible: true },
    filename: { width: 300, visible: true },
    size: { width: 120, visible: true },
    progress: { width: 140, visible: true },
    remaining: { width: 100, visible: true },
    speed: { width: 100, visible: true },
    status: { width: 120, visible: true },
    added: { width: 160, visible: true },
  })
  const [resizing, setResizing] = useState<string | null>(null)
  const [startX, setStartX] = useState(0)
  const [startWidth, setStartWidth] = useState(0)
  const { t } = useTranslation()

  // Sort files
  const sortedFiles = useMemo(() => {
    return [...files].sort((a, b) => {

      const aValue = a[sortColumn]
      const bValue = b[sortColumn]

      if (aValue === null && bValue !== null) return sortDirection === "asc" ? 1 : -1
      if (aValue !== null && bValue === null) return sortDirection === "asc" ? -1 : 1
      if (aValue === null && bValue === null) return 0

      if (typeof aValue === "string" && typeof bValue === "string") {
        return sortDirection === "asc"
          ? aValue.localeCompare(bValue)
          : bValue.localeCompare(aValue)
      }

      if (aValue instanceof Date && bValue instanceof Date) {
        return sortDirection === "asc"
          ? aValue.getTime() - bValue.getTime()
          : bValue.getTime() - aValue.getTime()
      }

      if (typeof aValue === "number" && typeof bValue === "number") {
        return sortDirection === "asc" ? aValue - bValue : bValue - aValue
      }

      return 0
    })
  }, [files, sortColumn, sortDirection])

  // Handle column header click for sorting
  const handleSort = (column: SortColumn) => {
    if (sortColumn === column) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc")
    } else {
      setSortColumn(column)
      setSortDirection("asc")
    }
  }

  // Start column resize
  const startResize = (e: React.MouseEvent, column: string) => {
    setResizing(column)
    setStartX(e.clientX)
    setStartWidth(columnWidths[column].width)

    document.addEventListener("mousemove", handleMouseMove)
    document.addEventListener("mouseup", stopResize)
    e.preventDefault()
  }

  // Handle mouse move during resize
  const handleMouseMove = (e: MouseEvent) => {
    if (resizing) {
      const width = Math.max(30, startWidth + (e.clientX - startX))
      setColumnWidths(prev => ({
        ...prev,
        [resizing]: {
          width: width,
          visible: width > 40 ? true : prev[resizing].visible,
        },
      }))
    }
  }

  // Stop resize
  const stopResize = () => {
    setResizing(null)
    document.removeEventListener("mousemove", handleMouseMove)
    document.removeEventListener("mouseup", stopResize)
  }

  // Cleanup event listeners on unmount
  useEffect(() => {
    return () => {
      document.removeEventListener("mousemove", handleMouseMove)
      document.removeEventListener("mouseup", stopResize)
    }
  }, [resizing])

  // Toggle column visibility
  const toggleColumnVisibility = (column: string) => {
    setColumnWidths(prev => ({
      ...prev,
      [column]: {
        ...prev[column],
        visible: !prev[column].visible,
        width: prev[column].visible ? 40 : 120,
      },
    }))
  }

  const allSelected = files.length > 0 && selectedFiles.length === files.length

  // Column labels map
  const getColumnLabel = (column: string) => {
    switch (column) {
      case "filename": return t('fileTable.name')
      case "size": return t('fileTable.size')
      case "progress": return t('fileTable.progress')
      case "remaining": return t('fileTable.remaining')
      case "speed": return t('fileTable.speed')
      case "status": return t('fileTable.status')
      case "added": return t('fileTable.added')
      default: return column
    }
  }

  return (
    <div className="bg-transparent h-full overflow-hidden flex flex-col">
      <div className="overflow-auto h-full pr-1.5 scrollbar-thin">
        <Table className="border-collapse border-spacing-0">
          <TableHeader className="bg-background/80 sticky top-0 z-20 backdrop-blur-md">
            <TableRow className="border-b border-white/[0.03] hover:bg-transparent">
              <TableHead
                style={{
                  width: `${columnWidths.select.width}px`,
                  position: "relative",
                  padding: "10px 12px",
                }}
                className="select-none transition-all duration-200"
              >
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={onSelectAll}
                  aria-label={t('fileTable.selectAll')}
                  className="rounded border-white/20 data-[state=checked]:bg-primary data-[state=checked]:text-black"
                />
              </TableHead>
              {Object.entries(columnWidths)
                .filter(([key]) => key !== "select")
                .map(([column, { width, visible }]) => (
                  <TableHead
                    key={column}
                    style={{
                      width: `${width}px`,
                      position: "relative",
                      padding: "10px 12px",
                    }}
                    aria-sort={sortColumn === column ? (sortDirection === "asc" ? "ascending" : "descending") : "none"}
                    className={`select-none transition-all duration-200 text-muted-foreground text-[10px] font-bold uppercase tracking-wider ${visible ? "" : "p-0"}`}
                  >
                    {visible ? (
                      <button
                        type="button"
                        onClick={() => handleSort(column as SortColumn)}
                        className="flex items-center gap-1 cursor-pointer hover:text-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm bg-transparent border-0 p-0 uppercase tracking-wider font-bold text-[10px] text-muted-foreground hover:text-white"
                      >
                        {getColumnLabel(column)}
                        {sortColumn === column && (
                          sortDirection === "asc" ? (
                            <ArrowUp className="h-3 w-3 text-primary" />
                          ) : (
                            <ArrowDown className="h-3 w-3 text-primary" />
                          )
                        )}
                      </button>
                    ) : (
                      <button
                        type="button"
                        aria-label={getColumnLabel(column)}
                        onClick={() => toggleColumnVisibility(column)}
                        className="h-full w-full flex items-center justify-center cursor-pointer bg-transparent border-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-sm"
                      >
                        <div className="w-1 h-3 bg-white/[0.1] rounded-full" />
                      </button>
                    )}
                    <div
                      className="absolute right-0 top-0 h-full w-1 cursor-col-resize bg-transparent hover:bg-primary/30 transition-colors"
                      onMouseDown={(e) => { e.stopPropagation(); startResize(e, column) }}
                    />
                  </TableHead>
                ))}
            </TableRow>
          </TableHeader>
          <TableBody className="before:block before:h-2 before:content-['']">
            {sortedFiles.length === 0 ? (
              <TableRow className="hover:bg-transparent border-none">
                <TableCell colSpan={Object.keys(columnWidths).length} className="h-40 text-center text-muted-foreground text-xs">
                  <motion.div
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2, ease: "easeOut" }}
                    className="flex flex-col items-center justify-center gap-2.5 py-8"
                  >
                    <div className="w-10 h-10 rounded-xl bg-white/[0.03] border border-white/[0.05] flex items-center justify-center">
                      <FolderOpen className="h-5 w-5 text-muted-foreground/70" />
                    </div>
                    <span className="text-xs">{t('fileTable.noFiles')}</span>
                  </motion.div>
                </TableCell>
              </TableRow>
            ) : (
              <AnimatePresence initial={false}>
                {sortedFiles.map((file) => {
                const isSelected = selectedFiles.includes(file.id)
                return (
                  <motion.tr
                    key={file.id}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.18, ease: "easeOut" }}
                    className={`cursor-pointer transition-colors duration-150 border-b border-white/[0.02] hover:bg-white/[0.025] relative ${
                      isSelected ? "bg-primary/[0.06]" : ""
                    }`}
                    style={{ height: "54px" }}
                    onClick={(e) => {
                      if ((e.target as HTMLElement).closest('[role="checkbox"]')) return
                      onToggleSelect(file.id)
                    }}
                    onDoubleClick={() => {
                      onDoubleClick?.(file.id)
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      onContextMenu?.(e, file)
                    }}
                  >
                    <TableCell className="py-2.5 px-3">
                      <Checkbox
                        checked={isSelected}
                        onCheckedChange={() => onToggleSelect(file.id)}
                        aria-label={t('fileTable.select', { filename: file.filename })}
                        className="rounded border-white/20 data-[state=checked]:bg-primary data-[state=checked]:text-black"
                      />
                    </TableCell>
                    {Object.entries(columnWidths)
                      .filter(([key]) => key !== "select")
                      .map(([column, { visible }]) => {
                        if (!visible) return <TableCell key={column} className="p-0 w-10" />

                        switch (column) {
                          case "filename":
                            return (
                              <TableCell key={column} className="py-2.5 px-3">
                                <div className="flex items-center gap-3 max-w-full">
                                  <div className="w-8 h-8 rounded-lg bg-white/[0.02] border border-white/[0.05] flex items-center justify-center shrink-0">
                                    <SystemFileIcon filename={file.filename} fallbackType={file.type} />
                                  </div>
                                  <span className="truncate text-xs font-semibold text-white/90 tracking-tight" title={file.filename}>{file.filename}</span>
                                </div>
                              </TableCell>
                            )
                          case "size":
                            return (
                              <TableCell key={column} className="py-2.5 px-3 text-xs text-muted-foreground font-mono">
                                {formatSize(file.size)}
                              </TableCell>
                            )
                          case "progress": {
                            const isActive = file.status.toLowerCase() === 'in progress' || file.status.toLowerCase() === 'downloading'
                            const progressRatio = Math.min(Math.max(file.progress || 0, 0), 100) / 100
                            return (
                              <TableCell key={column} className="py-2.5 px-3">
                                <div className="flex items-center gap-3">
                                  <div className="relative flex-1 h-1.5 bg-white/[0.04] rounded-full overflow-hidden">
                                    <motion.div
                                      className={`h-full w-full origin-left rounded-full ${isActive ? 'progress-active' : 'bg-primary/40'}`}
                                      initial={false}
                                      animate={{ scaleX: progressRatio }}
                                      transition={{ duration: 0.35, ease: "easeOut" }}
                                    />
                                  </div>
                                  <span className={`text-[10px] w-9 font-mono text-right font-bold ${isActive ? 'text-primary' : 'text-muted-foreground'}`}>
                                    {file.progress.toFixed(0)}%
                                  </span>
                                </div>
                              </TableCell>
                            )
                          }
                          case "remaining":
                            return (
                              <TableCell key={column} className="py-2.5 px-3 text-xs text-muted-foreground font-mono">
                                {(file.status.toLowerCase() === "in progress" || file.status.toLowerCase() === "downloading" || file.status.toLowerCase() === "paused") ? (
                                  <div className="flex items-center gap-1.5">
                                    <Clock className="h-3.5 w-3.5 text-primary opacity-80" />
                                    <span>{formatRemaining(file.remaining)}</span>
                                  </div>
                                ) : (
                                  <span className="opacity-40">-</span>
                                )}
                              </TableCell>
                            )
                          case "speed":
                            return (
                              <TableCell key={column} className="py-2.5 px-3 text-xs text-muted-foreground font-mono font-bold">
                                {file.speed ? formatSpeed(file.speed) : <span className="opacity-40">-</span>}
                              </TableCell>
                            )
                          case "status":
                            return (
                              <TableCell key={column} className="py-2.5 px-3">
                                <StatusBadge status={file.status} />
                              </TableCell>
                            )
                          case "added":
                            return (
                              <TableCell key={column} className="py-2.5 px-3 text-xs text-muted-foreground font-mono">
                                {formatDate(file.added)}
                              </TableCell>
                            )
                          default:
                            return (
                              <TableCell key={column} className="py-2.5 px-3 text-xs text-muted-foreground">
                                -
                              </TableCell>
                            )
                        }
                      })}
                  </motion.tr>
                )
              })}
              </AnimatePresence>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}

// File type icon component
function FileIcon({ type }: { type: FileItem["type"] }) {
  const getIconClass = () => {
    switch (type) {
      case "image": return "text-primary"
      case "document": return "text-icon-blue"
      case "video": return "text-icon-blue"
      case "audio": return "text-icon-violet"
      case "compressed": return "text-primary"
      default: return "text-icon-blue"
    }
  }

  switch (type) {
    case "image":
      return <Image className={`h-4 w-4 ${getIconClass()}`} />
    case "document":
      return <FileText className={`h-4 w-4 ${getIconClass()}`} />
    case "video":
      return <Video className={`h-4 w-4 ${getIconClass()}`} />
    case "audio":
      return <Music className={`h-4 w-4 ${getIconClass()}`} />
    case "compressed":
      return <FileArchive className={`h-4 w-4 ${getIconClass()}`} />
    default:
      return <File className={`h-4 w-4 ${getIconClass()}`} />
  }
}

// Global cache for icons to avoid redundant IPC calls
const iconCache: Record<string, string> = {}

function SystemFileIcon({ filename, fallbackType }: { filename: string, fallbackType: FileItem["type"] }) {
  const [iconStr, setIconStr] = useState<string | null>(null)

  useEffect(() => {
    if (!filename || filename === 'Unknown') return

    const extMatch = filename.match(/\.([a-zA-Z0-9]+)$/)
    const ext = extMatch ? extMatch[1].toLowerCase() : 'unknown'

    if (iconCache[ext]) {
      setIconStr(iconCache[ext])
      return
    }

    // Default folders/unknown might not have extensions, so we handle them specially
    if (ext === 'unknown') return

    import('@tauri-apps/api/core').then(({ invoke }) => {
      invoke<string>('get_file_icon', { ext })
        .then(base64Str => {
          iconCache[ext] = base64Str
          setIconStr(base64Str)
        })
        .catch(err => {
          // Keep fallback
          console.warn('Failed to load system icon for ext', ext, err)
        })
    })
  }, [filename])

  if (iconStr) {
    return <img src={iconStr} alt="" className="w-4 h-4 object-contain" />
  }

  return <FileIcon type={fallbackType} />
}

// Status badge component
function StatusBadge({ status }: { status: string }) {
  const { t } = useTranslation()

  const getStyle = (): { cls: string; dot: string } => {
    const s = status.toLowerCase()
    if (s === 'completed') return { cls: 'bg-icon-cyan/10 text-icon-cyan border-icon-cyan/20', dot: 'bg-icon-cyan' }
    if (s === 'in progress' || s === 'downloading') return { cls: 'bg-primary/10 text-primary border-primary/20', dot: 'bg-primary' }
    if (s === 'paused') return { cls: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20', dot: 'bg-yellow-400' }
    if (s === 'error' || s.startsWith('failed')) return { cls: 'bg-icon-purple/10 text-icon-purple border-icon-purple/20', dot: 'bg-icon-purple' }
    if (s === 'pending') return { cls: 'bg-muted/80 text-muted-foreground border-border/30', dot: 'bg-muted-foreground' }
    return { cls: 'bg-muted text-muted-foreground border-border/30', dot: 'bg-muted-foreground' }
  }

  const { cls, dot } = getStyle()

  const getStatusLabel = () => {
    switch (status) {
      case "in progress": return t('fileTable.inProgress')
      case "downloading": return t('fileTable.downloading')
      default: return status.charAt(0).toUpperCase() + status.slice(1)
    }
  }

  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-full text-xs font-medium border max-w-full ${cls}`}>
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dot}`} />
      <span className="truncate">{getStatusLabel()}</span>
    </span>
  )
}

export default FileTable