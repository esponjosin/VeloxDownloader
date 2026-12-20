"use client"

import { useEffect, useState, useMemo, useCallback, useRef } from 'react'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { AnimatePresence } from 'motion/react'
import { FileTable } from './file-table'
import { FilterSidebar } from './filter-sidebar'
import { Toolbar } from './toolbar'
import { DownloadOptions } from './download-options'
import { DownloadDialog, type DownloadDialogItem } from './download-dialog'
import { DeleteConfirmModal } from './delete-dialog'
import { ContextMenu } from './context-menu'
import { DownloadDetailPanel } from './download-detail'
import SpeedWidget from './speedometer'
import type { FileItem, FilterType as TFilterType, Queue } from '../lib/file-types'
import { inferFileType } from '../lib/formatters'
import { revealItemInDir } from '@tauri-apps/plugin-opener';
import { LinkExpiredModal } from './link-expired-modal'
import { useToast } from './toast'
import { useTranslation } from 'react-i18next'

export function DownloadManager() {
  const { toast } = useToast()
  const { t } = useTranslation()
  const [files, setFiles] = useState<FileItem[]>([])
  const [activeFilter, setActiveFilter] = useState<TFilterType>("all")
  const [selectedFiles, setSelectedFiles] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [showUrlDialog, setShowUrlDialog] = useState(false)
  const [dialogMode, setDialogMode] = useState<'single' | 'batch'>('single')
  const [batchItems, setBatchItems] = useState<DownloadDialogItem[]>([])
  const [showOptionsDialog, setShowOptionsDialog] = useState(false)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const [showSettings, setShowSettings] = useState(false)
  const [downloadUrl, setDownloadUrl] = useState("")
  const [downloadPath, setDownloadPath] = useState("")
  const [downloadFilename, setDownloadFilename] = useState("")
  const [downloadSize, setDownloadSize] = useState<number>(0)
  const [pendingDownload, setPendingDownload] = useState<{ id: string; url: string; filename: string; size: number; referrer: string; cookies: string } | null>(null)

  // CDN Link Recovery state
  const [expiredTask, setExpiredTask] = useState<{ id: string; filename: string; referrer: string; errorMsg: string } | null>(null)
  const expiredTaskRef = useRef<{ id: string; filename: string; referrer: string; errorMsg: string } | null>(null)
  const recoveryModeRef = useRef<string | null>(null) // taskId in recovery mode
  const mainRef = useRef<HTMLDivElement>(null)
  const optionsDialogOpenRef = useRef(false)
  const batchDialogOpenRef = useRef(false)
  const dialogModeRef = useRef<'single' | 'batch'>('single')
  const batchStartedRef = useRef(false)
  const pendingDownloadRef = useRef<{ id: string; url: string; filename: string; size: number; referrer: string; cookies: string } | null>(null)
  const batchItemsRef = useRef<DownloadDialogItem[]>([])

  // Keep refs in sync so the persistent pending-download listener never reads stale state.
  useEffect(() => { expiredTaskRef.current = expiredTask }, [expiredTask])
  useEffect(() => { optionsDialogOpenRef.current = showOptionsDialog }, [showOptionsDialog])
  useEffect(() => { batchDialogOpenRef.current = showUrlDialog }, [showUrlDialog])
  useEffect(() => { dialogModeRef.current = dialogMode }, [dialogMode])
  useEffect(() => { pendingDownloadRef.current = pendingDownload }, [pendingDownload])
  useEffect(() => { batchItemsRef.current = batchItems }, [batchItems])

  const toExtensionItem = (d: any): DownloadDialogItem => ({
    id: crypto.randomUUID(),
    pendingId: d.id || d.pendingId || undefined,
    url: d.url,
    filename: d.filename || d.url.split('/').pop()?.split('?')[0] || 'download',
    size: d.size || undefined,
    fromExtension: true,
    referrer: d.referrer || '',
    cookies: d.cookies || '',
  })

  const processPendingItems = useCallback((rawItems: any[]) => {
    const remaining: any[] = []
    for (const d of rawItems) {
      if (!d?.url) continue
      // If we're in recovery mode, auto-apply the new URL to the stalled task
      if (recoveryModeRef.current) {
        const recoveringId = recoveryModeRef.current
        const task = expiredTaskRef.current
        if (task?.id === recoveringId) {
          invoke('update_task_url', { id: recoveringId, newUrl: d.url }).then(() => {
            return invoke('engine_resume_download', { id: recoveringId })
          }).catch(console.error)
          setExpiredTask(null)
          recoveryModeRef.current = null
        }
        continue
      }
      remaining.push(d)
    }
    if (remaining.length === 0) return

    const incoming = remaining.map(toExtensionItem)

    // Add dialog already open: append to the current batch (switching from single to batch if needed).
    if (batchDialogOpenRef.current) {
      if (dialogModeRef.current === 'batch') {
        setBatchItems((prev) => [...prev.filter((item) => item.url.trim() || item.filename.trim()), ...incoming])
      } else {
        dialogModeRef.current = 'batch'
        setDialogMode('batch')
        setBatchItems(incoming)
      }
      return
    }

    // Single options dialog open: switch to the batch dialog with both downloads.
    if (optionsDialogOpenRef.current) {
      const existing = pendingDownloadRef.current
      const items = existing ? [toExtensionItem(existing), ...incoming] : incoming
      pendingDownloadRef.current = null
      optionsDialogOpenRef.current = false
      batchDialogOpenRef.current = true
      dialogModeRef.current = 'batch'
      setDialogMode('batch')
      setPendingDownload(null)
      setShowOptionsDialog(false)
      setBatchItems(items)
      setShowUrlDialog(true)
      return
    }

    if (incoming.length > 1) {
      batchDialogOpenRef.current = true
      dialogModeRef.current = 'batch'
      setDialogMode('batch')
      setBatchItems(incoming)
      setShowUrlDialog(true)
      return
    }

    const item = incoming[0]
    const pending = {
      id: item.pendingId || '',
      url: item.url,
      filename: item.filename,
      size: item.size ?? 0,
      referrer: item.referrer || '',
      cookies: item.cookies || '',
    }
    setDownloadUrl(pending.url)
    setDownloadFilename(pending.filename)
    setDownloadSize(pending.size)
    setPendingDownload(pending)
    pendingDownloadRef.current = pending
    optionsDialogOpenRef.current = true
    setShowOptionsDialog(true)
  }, [])

  const drainPendingDownloads = useCallback(async () => {
    try {
      const items = await invoke<any[]>('take_pending_downloads')
      if (Array.isArray(items) && items.length > 0) processPendingItems(items)
    } catch (e) {
      console.error('Failed to drain pending downloads:', e)
    }
  }, [processPendingItems])

  const drainPendingRef = useRef(drainPendingDownloads)
  useEffect(() => { drainPendingRef.current = drainPendingDownloads }, [drainPendingDownloads])

  // Updater status notifications
  useEffect(() => {
    let active = true
    let unlisten: (() => void) | undefined
    listen<any>('update-status', (event) => {
      if (!active) return
      const status = event.payload
      if (!status) return
      if (status.state === 'ready') {
        toast('info', t('updates.readyToast', { version: status.version }))
      } else if (status.state === 'upToDate' && status.manual) {
        toast('success', t('toolbar.alreadyLatest'))
      } else if (status.state === 'error' && status.manual) {
        toast('error', `${t('toolbar.updateError')}: ${status.message}`)
      }
    }).then((fn) => {
      if (active) unlisten = fn
      else fn()
    })
    return () => {
      active = false
      if (unlisten) unlisten()
    }
  }, [toast, t])

  const [globalSpeed, setGlobalSpeed] = useState(0)
  const [maxConcurrent, setMaxConcurrent] = useState(3)
  const [defaultConnections, setDefaultConnections] = useState(8)
  const [queues, setQueues] = useState<Queue[]>([])

  // Context menu state
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number; file: FileItem } | null>(null)
  // Detail panel state
  const [detailFileId, setDetailFileId] = useState<string | null>(null)

  // Fetch initial downloads and listen for updates
  useEffect(() => {
    // Track completion of initial data loading
    let configDone = false
    let downloadsDone = false
    const tryFinishLoad = () => { if (configDone && downloadsDone) setLoading(false) }

    // Get config
    invoke('get_config').then((response: any) => {
      if (response?.code === 1 && response.config) {
        setDownloadPath(response.config.defaultDownloadFolder || '')
        setDefaultConnections(response.config.defaultConnections || 8)
        setMaxConcurrent(response.config.concurrency || 3)
        if (Array.isArray(response.config.queues)) {
          setQueues(response.config.queues)
        }
      }
    }).catch((err) => {
      console.error('Failed to load config:', err)
      setError(t('app.loadConfigError'))
    }).finally(() => {
      configDone = true
      tryFinishLoad()
    })

    // Load initial downloads from engine (single source of truth)
    invoke('get_engine_downloads').then((downloads: any) => {
      if (Array.isArray(downloads)) {
        const initialFiles: FileItem[] = downloads.map((d: any) => ({
          id: d.id,
          filename: d.filename || 'Unknown',
          url: d.url || '',
          referrer: d.referrer || '',
          size: d.size || 0,
          downloaded: d.downloaded || 0,
          progress: d.progress || 0,
          remaining: d.remaining ?? null,
          speed: d.speed ?? null,
          status: d.status || 'pending',
          added: d.added ? new Date(d.added) : new Date(),
          type: inferFileType(d.filename || 'file'),
          path: d.path || ''
        }))
        setFiles(initialFiles)

        // Filter out completed downloads whose files no longer exist on disk
        const completed = initialFiles.filter(f => f.status === 'completed' && f.path)
        if (completed.length > 0) {
          invoke<boolean[]>('check_files_exist', { paths: completed.map(f => f.path) })
            .then(exists => {
              const missingPaths = new Set(completed.filter((_, i) => !exists[i]).map(f => f.path))
              if (missingPaths.size > 0) {
                setFiles(prev => prev.filter(f => !missingPaths.has(f.path)))
              }
            })
            .catch(() => { /* best effort */ })
        }
      }
    }).catch((err) => {
      console.error('Failed to load downloads:', err)
      setError(t('app.loadDownloadsError'))
    }).finally(() => {
      downloadsDone = true
      tryFinishLoad()
    })

    // Listen for NEW downloads (from extension/TCP/UI pipeline)
    const unlistenNew = listen('new-download', (event) => {
      const d: any = event.payload
      if (!d?.id) return
      setFiles(prev => {
        // Don't duplicate if already exists
        if (prev.some(f => f.id === d.id)) return prev
        return [...prev, {
          id: d.id,
          filename: d.filename || 'Unknown',
          url: d.url || '',
          referrer: d.referrer || '',
          size: d.size || 0,
          downloaded: d.downloaded || 0,
          progress: d.progress || 0,
          remaining: d.remaining ?? null,
          speed: d.speed ?? null,
          status: d.status || 'pending',
          added: new Date(),
          type: inferFileType(d.filename || 'file'),
          path: d.path || ''
        }]
      })
    })

    // Listen for download progress events
    const unlistenProgress = listen('download-progress', (event) => {
      const payload: any = event.payload
      let data: any = payload
      if (typeof payload === 'string') {
        try { data = JSON.parse(payload) } catch { return }
      }

      setFiles(prev => {
        const idx = prev.findIndex(f => f.id === data.id)
        if (idx >= 0) {
          const copy = [...prev]
          const prevFile = copy[idx]
          copy[idx] = {
            ...prevFile,
            progress: data.progress || 0,
            downloaded: data.downloaded || 0,
            size: data.total || prevFile.size,
            speed: data.speed ?? null,
            remaining: data.remaining ?? null,
            status: data.status,
            filename: data.filename || prevFile.filename
          }

          // Detect expired link errors
          if (data.status && typeof data.status === 'string') {
            const st = data.status.toLowerCase()
            if (
              (st.includes('failed') || st.includes('error')) &&
              (st.includes('expired') || st.includes('403') || st.includes('404') || st.includes('410') || st.includes('451') || st.includes('inaccessible'))
            ) {
              // Show recovery modal (only once per task)
              setExpiredTask(prev2 => {
                if (prev2?.id === data.id) return prev2
                return {
                  id: data.id,
                  filename: data.filename || prevFile.filename,
                  referrer: prevFile.referrer || '',
                  errorMsg: data.status
                }
              })
            }
          }

          return copy
        } else {
          // New download appeared — only add if it's still active (not terminal)
          const status = (data.status || '').toLowerCase();
          if (status === 'cancelled' || status === 'completed' || status === 'failed' || status.includes('error')) {
            return prev; // Ignore terminal events for unknown IDs
          }
          return [...prev, {
            id: data.id,
            filename: data.filename || 'Unknown',
            url: '',
            referrer: '',
            size: data.total || 0,
            downloaded: data.downloaded || 0,
            progress: data.progress || 0,
            remaining: data.remaining ?? null,
            speed: data.speed ?? null,
            status: data.status,
            added: new Date(),
            type: inferFileType(data.filename || 'file'),
            path: ''
          }]
        }
      })

      // We don't update globalSpeed here anymore, as it represents the *limit*, not the sum.
    })

    // Listen for extension-initiated downloads pending user confirmation.
    // Rust queues them so cold-start messages are not lost before the webview mounts.
    const unlistenPending = listen('pending-download', () => {
      drainPendingRef.current()
    })
    // Drain anything that arrived while the frontend was still loading (after the listener is attached)
    unlistenPending.then(() => {
      drainPendingRef.current()
    }).catch(() => { })

    // Native channel closed: the extension resumes unconfirmed downloads in the browser,
    // so remove those items from the confirmation UI without rejecting them again.
    const unlistenPendingCancelled = listen<string[]>('pending-downloads-cancelled', (event) => {
      const ids = Array.isArray(event.payload) ? event.payload : []
      if (ids.length === 0) return

      const currentBatch = batchItemsRef.current
      const remaining = currentBatch.filter((item) => !item.pendingId || !ids.includes(item.pendingId))
      if (remaining.length !== currentBatch.length) {
        batchItemsRef.current = remaining
        setBatchItems(remaining)
        if (remaining.length === 0 && batchDialogOpenRef.current && dialogModeRef.current === 'batch') {
          batchDialogOpenRef.current = false
          dialogModeRef.current = 'single'
          setDialogMode('single')
          setShowUrlDialog(false)
        }
      }

      const single = pendingDownloadRef.current
      if (single && single.id && ids.includes(single.id)) {
        pendingDownloadRef.current = null
        optionsDialogOpenRef.current = false
        setPendingDownload(null)
        setShowOptionsDialog(false)
      }
    })

    // Listen for tray "open settings" event
    const unlistenTraySettings = listen('tray-open-settings', () => {
      setShowSettings(true)
    })

    return () => {
      unlistenNew.then(u => u()).catch(() => { })
      unlistenProgress.then(u => u()).catch(() => { })
      unlistenPending.then(u => u()).catch(() => { })
      unlistenPendingCancelled.then(u => u()).catch(() => { })
      unlistenTraySettings.then(u => u()).catch(() => { })
    }
  }, [])

  // CDN Recovery handlers
  const handleAutoRecover = useCallback((taskId: string, referrer: string) => {
    recoveryModeRef.current = taskId
    // Open referrer in the system browser so the extension can intercept the new CDN link
    invoke('open_url_in_browser', { url: referrer }).catch(console.error)
  }, [])

  const handleManualRecover = useCallback(async (taskId: string, newUrl: string) => {
    try {
      await invoke('update_task_url', { id: taskId, newUrl })
      await invoke('engine_resume_download', { id: taskId })
      setExpiredTask(null)
      recoveryModeRef.current = null
    } catch (e) {
      console.error('Failed to recover download:', e)
    }
  }, [])

  const handleDismissRecovery = useCallback(() => {
    setExpiredTask(null)
    recoveryModeRef.current = null
  }, [])

  const handleAddDownload = useCallback(() => {
    batchStartedRef.current = false
    batchDialogOpenRef.current = true
    dialogModeRef.current = 'single'
    setDialogMode('single')
    setBatchItems([])
    setShowUrlDialog(true)
  }, [])

  const rejectExtensionItems = useCallback((items: DownloadDialogItem[]) => {
    for (const item of items) {
      if (!item.fromExtension) continue
      invoke('reject_pending_download', {
        url: item.url,
        referrer: item.referrer || '',
        pendingId: item.pendingId || null,
      }).catch(console.error)
    }
  }, [])

  const handleDialogStart = useCallback(async (items: DownloadDialogItem[]) => {
    const valid = items.filter((item) => item.url.trim() && item.filename.trim())
    if (valid.length === 0) return
    await invoke('add_batch_downloads', {
      items: valid.map((it) => ({
        url: it.url.trim(),
        filename: it.filename.trim(),
        path: downloadPath,
        chunks: defaultConnections,
        max_speed: 0,
        size: it.size ?? 0,
        referrer: it.referrer || '',
        cookies: it.cookies || '',
        pending_id: it.pendingId || null,
      })),
    })
    batchStartedRef.current = true
    batchDialogOpenRef.current = false
    dialogModeRef.current = 'single'
    setDialogMode('single')
    setBatchItems([])
    setShowUrlDialog(false)
    toast('success', t('toast.batchStarted', { count: valid.length }))
  }, [downloadPath, defaultConnections, toast, t])

  const handleSingleStart = useCallback(async (url: string, path: string, filename: string, size: number) => {
    await invoke('add_download', {
      url,
      path: path || downloadPath,
      filename,
      size,
    })
    batchDialogOpenRef.current = false
    dialogModeRef.current = 'single'
    setDialogMode('single')
    toast('success', t('toast.downloadStarted'))
  }, [downloadPath, toast, t])

  const handleOptionsSubmit = useCallback(async (path: string, filename: string) => {
    try {
      if (pendingDownload) {
        // Extension-initiated download — use confirm_download which takes referrer
        await invoke('confirm_download', {
          url: pendingDownload.url,
          path: path || downloadPath,
          filename,
          size: pendingDownload.size,
          referrer: pendingDownload.referrer,
          cookies: pendingDownload.cookies || '',
          pendingId: pendingDownload.id || null,
        })
        pendingDownloadRef.current = null
        setPendingDownload(null)
      } else {
        // User-initiated download via URL dialog
        await invoke('add_download', {
          url: downloadUrl,
          path: path || downloadPath,
          filename,
          size: downloadSize
        })
      }
      optionsDialogOpenRef.current = false
      setShowOptionsDialog(false)
      toast('success', t('toast.downloadStarted'))
    } catch (error) {
      toast('error', t('toast.downloadFailed'))
      console.error('Failed to add download:', error)
    }
  }, [downloadUrl, downloadPath, downloadSize, pendingDownload, toast, t])

  // Filter files based on active filter
  const filteredFiles = useMemo(() => {
    return files.filter((file) => {
      switch (activeFilter) {
        case "all":
          return true
        case "completed":
          return file.status.toLowerCase() === "completed"
        case "in-progress":
          return file.status.toLowerCase() === "in progress" || file.status.toLowerCase() === "downloading"
        case "paused":
          return file.status.toLowerCase() === "paused"
        case "error": {
          const status = file.status.toLowerCase()
          return status === "error" || status.startsWith("failed")
        }
        case "document":
          return file.type.toLowerCase() === "document"
        case "image":
          return file.type.toLowerCase() === "image"
        case "video":
          return file.type.toLowerCase() === "video"
        case "audio":
          return file.type.toLowerCase() === "audio"
        case "compressed":
          return file.type.toLowerCase() === "compressed"
        default:
          return true
      }
    })
  }, [files, activeFilter])


  const handleMaxConcurrentChange = useCallback(async (val: number) => {
    setMaxConcurrent(val)
    await invoke('set_max_concurrent', { max: val }).catch(console.error)
  }, [])

  const handleGlobalSpeedChange = useCallback(async (valBytes: number) => {
    setGlobalSpeed(valBytes)
    await invoke('set_global_speed_limit', { limit: valBytes }).catch(console.error)
  }, [])

  const handleDefaultConnectionsChange = useCallback(async (val: number) => {
    setDefaultConnections(val)
    await invoke('update_config', { key: 'defaultConnections', value: val }).catch(console.error)
  }, [])

  const handleDefaultDownloadFolderChange = useCallback(async (folder: string) => {
    setDownloadPath(folder)
    await invoke('update_config', { key: 'defaultDownloadFolder', value: folder }).catch(console.error)
  }, [])


  const handleCreateQueue = useCallback((name: string) => {
    if (selectedFiles.length === 0) return
    const newQueue: Queue = {
      id: Math.random().toString(36).substring(7),
      name,
      fileIds: [...selectedFiles]
    }
    setQueues(prev => {
      const next = [...prev, newQueue]
      invoke('update_queues', { queues: next }).catch(console.error)
      return next
    })
    setSelectedFiles([])
  }, [selectedFiles])

  const handleStartQueue = useCallback(async (queueId: string) => {
    const q = queues.find(q => q.id === queueId)
    if (!q) return
    for (const fileId of q.fileIds) {
      await invoke('engine_resume_download', { id: fileId }).catch(console.error)
    }
  }, [queues])

  const handlePauseQueue = useCallback(async (queueId: string) => {
    const q = queues.find(q => q.id === queueId)
    if (!q) return
    for (const fileId of q.fileIds) {
      await invoke('engine_pause_download', { id: fileId }).catch(console.error)
    }
  }, [queues])

  const handleDeleteQueue = useCallback((queueId: string) => {
    setQueues(prev => {
      const next = prev.filter(q => q.id !== queueId)
      invoke('update_queues', { queues: next }).catch(console.error)
      return next
    })
  }, [])

  const handleResume = useCallback(async () => {
    if (selectedFiles.length === 0) return
    for (const fileId of selectedFiles) {
      await invoke('engine_resume_download', { id: fileId }).catch(console.error)
    }
    toast('info', t('toast.resumed', { count: selectedFiles.length }))
  }, [selectedFiles, toast, t])

  const handleStop = useCallback(async () => {
    if (selectedFiles.length === 0) return
    for (const fileId of selectedFiles) {
      await invoke('engine_pause_download', { id: fileId }).catch(console.error)
    }
    toast('warning', t('toast.paused', { count: selectedFiles.length }))
  }, [selectedFiles, toast, t])

  const handleStopAll = useCallback(async () => {
    for (const file of files) {
      await invoke('engine_pause_download', { id: file.id }).catch(console.error)
    }
  }, [files])

  const handleDelete = useCallback(() => {
    if (selectedFiles.length === 0) return
    setShowDeleteModal(true)
  }, [selectedFiles])

  const handleDeleteListOnly = useCallback(() => {
    setFiles(prev => prev.filter(f => !selectedFiles.includes(f.id)))
    for (const fileId of selectedFiles) {
      invoke('remove_download', { id: fileId, deleteFile: false }).catch(console.error)
    }
    setSelectedFiles([])
    setShowDeleteModal(false)
    toast('info', t('toast.removedFromList'))
  }, [selectedFiles, toast, t])

  const handleDeleteAll = useCallback(() => {
    setFiles(prev => prev.filter(f => !selectedFiles.includes(f.id)))
    for (const fileId of selectedFiles) {
      invoke('remove_download', { id: fileId, deleteFile: true }).catch(console.error)
    }
    setSelectedFiles([])
    setShowDeleteModal(false)
    toast('success', t('toast.deletedPermanently'))
  }, [selectedFiles, toast, t])

  const handleToggleSelect = useCallback((fileId: string) => {
    setSelectedFiles(prev =>
      prev.includes(fileId)
        ? prev.filter(id => id !== fileId)
        : [...prev, fileId]
    )
  }, [])

  const handleSelectAll = useCallback((select: boolean) => {
    if (select) {
      setSelectedFiles(filteredFiles.map(f => f.id))
    } else {
      setSelectedFiles([])
    }
  }, [filteredFiles])

  // Context menu handlers
  const handleContextMenu = useCallback((e: React.MouseEvent, file: FileItem) => {
    e.preventDefault()
    setContextMenu({ x: e.clientX, y: e.clientY, file })
  }, [])

  const handlePauseSingle = useCallback(async (id: string) => {
    await invoke('engine_pause_download', { id }).catch(console.error)
  }, [])

  const handleResumeSingle = useCallback(async (id: string) => {
    await invoke('engine_resume_download', { id }).catch(console.error)
  }, [])

  const handleCancelSingle = useCallback(async (id: string) => {
    await invoke('engine_cancel_download', { id }).catch(console.error)
  }, [])

  const handleDeleteSingle = useCallback(async (id: string) => {
    setFiles(prev => prev.filter(f => f.id !== id))
    await invoke('engine_cancel_download', { id }).catch(console.error)
  }, [])

  const handleCopyUrl = useCallback(async (id: string) => {
    const file = files.find(f => f.id === id)
    if (file?.url) {
      try { await navigator.clipboard.writeText(file.url) } catch { }
    }
  }, [files])

  const handleOpenFolder = useCallback(async (id: string) => {
    const file = files.find(f => f.id === id)
    if (file?.path) {
      try {
        const dir = file.path
        if (dir) {
          await revealItemInDir(dir)
        }
      } catch (e) {
        console.error('Failed to open folder:', e)
      }
    }
  }, [files])

  const handleRowClick = useCallback((fileId: string) => {
    setDetailFileId(fileId)
  }, [])

  const filesRef = useRef(files)
  useEffect(() => { filesRef.current = files }, [files])

  //File watcher: remove completed downloads whose files were deleted from disk
  useEffect(() => {
    const interval = setInterval(async () => {
      const finished = filesRef.current.filter(f =>
        f.status === 'completed' || f.status === 'error' || f.status.includes('failed') || f.status.includes('cancelled')
      )
      if (finished.length === 0) return
      try {
        const paths = finished.map(f => f.path || '')
        const exists: boolean[] = await invoke('check_files_exist', { paths })
        const missing = finished.filter((_, i) => !exists[i])
        if (missing.length > 0) {
          setFiles(prev => prev.filter(f => !missing.some(m => m.id === f.id)))
          for (const m of missing) {
            invoke('remove_download', { id: m.id, deleteFile: false }).catch(() => {})
          }
          toast('warning', t('toast.filesRemovedFromDisk', { count: missing.length }))
        }
      } catch { /* ignore background errors */ }
    }, 60000)
    return () => clearInterval(interval)
  }, [toast, t])

  const currentSpeed = useMemo(() => files.reduce((acc, f) => acc + (f.speed || 0), 0), [files])

  if (error) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-background">
        <div className="text-destructive text-lg mb-2">{error}</div>
        <p className="text-muted-foreground text-sm mb-4">{t('app.checkConsole')}</p>
        <button
          onClick={() => window.location.reload()}
          className="px-5 py-2.5 bg-primary text-primary-foreground rounded-full hover:scale-105 transition-all text-sm font-semibold"
        >
          {t('app.retry')}
        </button>
      </div>
    )
  }

  if (loading) {
    return (
      <div className="flex flex-col items-center justify-center h-full bg-background">
        <div className="w-10 h-10 border-2 border-primary/30 border-t-primary rounded-full animate-spin mb-4" />
        <p className="text-muted-foreground text-sm">{t('app.loading')}</p>
      </div>
    )
  }

  return (
    <div ref={mainRef} className="flex flex-col h-full bg-background">
      <Toolbar
        onAddDownload={handleAddDownload}
        onResume={handleResume}
        onStop={handleStop}
        onStopAll={handleStopAll}
        onDelete={handleDelete}
        hasSelection={selectedFiles.length > 0}
        globalSpeed={globalSpeed}
        currentSpeed={currentSpeed}
        maxConcurrent={maxConcurrent}
        onSpeedChange={handleGlobalSpeedChange}
        onMaxConcurrentChange={handleMaxConcurrentChange}
        defaultConnections={defaultConnections}
        onDefaultConnectionsChange={handleDefaultConnectionsChange}
        defaultDownloadFolder={downloadPath}
        onDefaultDownloadFolderChange={handleDefaultDownloadFolderChange}
        queues={queues}
        onCreateQueue={handleCreateQueue}
        onStartQueue={handleStartQueue}
        onPauseQueue={handlePauseQueue}
        onDeleteQueue={handleDeleteQueue}
        files={files}
        isSettingsOpen={showSettings}
        onSettingsOpen={() => setShowSettings(true)}
        onSettingsClose={() => setShowSettings(false)}
      />

      <div className="flex flex-1 overflow-hidden">
        <FilterSidebar
          activeFilter={activeFilter}
          onFilterChange={setActiveFilter}
        />
        <div className="flex-1 overflow-auto p-2">
          <FileTable
            files={filteredFiles}
            selectedFiles={selectedFiles}
            onToggleSelect={handleToggleSelect}
            onSelectAll={handleSelectAll}
            onDoubleClick={handleRowClick}
            onContextMenu={handleContextMenu}
          />
        </div>
      </div>

      <DownloadDialog
        open={showUrlDialog}
        mode={dialogMode}
        onModeChange={(mode) => {
          dialogModeRef.current = mode
          setDialogMode(mode)
        }}
        onOpenChange={(open) => {
          if (!open) {
            if (!batchStartedRef.current) rejectExtensionItems(batchItems)
            batchStartedRef.current = false
            batchDialogOpenRef.current = false
            dialogModeRef.current = 'single'
            setDialogMode('single')
            setBatchItems([])
          } else {
            batchDialogOpenRef.current = true
          }
          setShowUrlDialog(open)
        }}
        items={batchItems}
        onChange={setBatchItems}
        onStart={handleDialogStart}
        onSingleStart={handleSingleStart}
        defaultPath={downloadPath}
      />

      <DownloadOptions
        open={showOptionsDialog}
        onOpenChange={async (open) => {
          if (!open && pendingDownload) {
            // User rejected the extension-captured download — send it back to the browser
            try {
              await invoke('reject_pending_download', {
                url: pendingDownload.url,
                referrer: pendingDownload.referrer,
                pendingId: pendingDownload.id || null,
              })
            } catch (e) {
              console.error('reject_pending_download failed:', e)
            }
            pendingDownloadRef.current = null
            setPendingDownload(null)
          }
          optionsDialogOpenRef.current = open
          setShowOptionsDialog(open)
        }}
        url={downloadUrl}
        defaultPath={downloadPath}
        defaultFilename={downloadFilename}
        onSubmit={handleOptionsSubmit}
      />

      <DeleteConfirmModal
        show={showDeleteModal}
        onCancel={() => setShowDeleteModal(false)}
        onListOnly={handleDeleteListOnly}
        onDeleteAll={handleDeleteAll}
      />

      <SpeedWidget
        entries={files.map(f => ({ id: f.id, speed: f.speed || 0 }))}
        onSpeedChange={handleGlobalSpeedChange}
      />

      {/* CDN Link Recovery Modal */}
      <AnimatePresence>
        {expiredTask && (
          <LinkExpiredModal
            key={expiredTask.id}
            taskId={expiredTask.id}
            filename={expiredTask.filename}
            referrer={expiredTask.referrer}
            errorMsg={expiredTask.errorMsg}
            onAutoRecover={handleAutoRecover}
            onManualRecover={handleManualRecover}
            onDismiss={handleDismissRecovery}
          />
        )}
      </AnimatePresence>

      {/* Context Menu */}
      <AnimatePresence>
        {contextMenu && (
          <ContextMenu
            key={`${contextMenu.file.id}-${contextMenu.x}-${contextMenu.y}`}
            x={contextMenu.x}
            y={contextMenu.y}
            file={contextMenu.file}
            onClose={() => setContextMenu(null)}
            onPause={handlePauseSingle}
            onResume={handleResumeSingle}
            onCancel={handleCancelSingle}
            onDelete={handleDeleteSingle}
            onCopyUrl={handleCopyUrl}
            onOpenFolder={handleOpenFolder}
            onShowDetail={(id) => { setDetailFileId(id); setContextMenu(null) }}
          />
        )}
      </AnimatePresence>

      {/* Detail Panel */}
      <AnimatePresence>
        {detailFileId && (
          <DownloadDetailPanel
            key={detailFileId}
            fileId={detailFileId}
            onClose={() => setDetailFileId(null)}
          />
        )}
      </AnimatePresence>
    </div>
  )
}

export default DownloadManager