"use client"

import { useEffect, useState, useRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { invoke } from '@tauri-apps/api/core'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "./ui/select"
import clsx from "clsx"
import { Zap } from "lucide-react"

type SpeedPresetName = "slow" | "medium" | "fast" | "unlimited"

interface Entry {
  id: string
  speed: number
}

interface SpeedWidgetProps {
  entries: Entry[]
  onSpeedChange?: (limitBytes: number) => void
}

export default function SpeedWidget({ entries, onSpeedChange }: SpeedWidgetProps) {
  const [speed, setSpeed] = useState(0)
  const [selectedPreset, setSelectedPreset] = useState<SpeedPresetName>("medium")
  const [presets, setPresets] = useState<Record<SpeedPresetName, number>>({
    slow: 1,
    medium: 2,
    fast: 5,
    unlimited: 0
  })
  const [expanded, setExpanded] = useState(false)
  const leaveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { t } = useTranslation()

  const speedLabels: Record<SpeedPresetName, string> = {
    slow: t('speed.slow'),
    medium: t('speed.medium'),
    fast: t('speed.fast'),
    unlimited: t('speed.unlimited')
  }

  // Fetch config on mount
  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const result = await invoke<{ code: number; config?: { selectedPreset?: SpeedPresetName; speedPresets?: Record<SpeedPresetName, number> } }>('get_config')
        if (result?.code === 1 && result.config) {
          setSelectedPreset(result.config.selectedPreset || "medium")
          setPresets(result.config.speedPresets || {
            slow: 1,
            medium: 2,
            fast: 5,
            unlimited: 0
          })
        }
      } catch (e) {
        console.warn('Failed to fetch config:', e)
      }
    }
    fetchConfig()
  }, [])

  // Update speed from entries
  useEffect(() => {
    const totalSpeed = entries.reduce((a, e) => a + e.speed, 0)
    setSpeed(totalSpeed)
  }, [entries])

  const handlePresetChange = async (value: SpeedPresetName) => {
    setSelectedPreset(value)
    const limitBytes = value === "unlimited" ? 0 : presets[value] * 1024 * 1024
    try {
      await invoke('update_config', { key: 'selectedPreset', value })
      if (onSpeedChange) onSpeedChange(limitBytes)
    } catch (e) {
      console.error('Failed to update preset:', e)
    }
  }

  const handleMouseEnter = () => {
    if (leaveTimeout.current) clearTimeout(leaveTimeout.current)
    setExpanded(true)
  }

  const handleMouseLeave = () => {
    leaveTimeout.current = setTimeout(() => {
      setExpanded(false)
    }, 200)
  }

  const formatSpeedValue = (bytes: number) => {
    if (bytes === 0) return "∞"
    if (bytes < 1024) return `${bytes} B/s`
    const units = ['KB/s', 'MB/s', 'GB/s']
    let v = bytes
    let i = -1
    while (v >= 1024 && i < units.length - 1) { v /= 1024; i++ }
    return `${v.toFixed(1)} ${units[i]}`
  }

  const activeCount = useMemo(() => 
    entries.filter(e => e.speed > 0).length,
    [entries]
  )

  return (
    <div
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className={clsx(
        "fixed bottom-4 right-4 transition-all duration-300 ease-in-out z-50 text-white shadow-lg",
        "bg-card/90 border border-border/50",
        "rounded-2xl overflow-hidden"
      )}
      style={{
        width: expanded ? 280 : 160,
        padding: expanded ? "0.75rem 1rem" : "0.5rem 0.75rem",
        display: "flex",
        alignItems: "center",
        justifyContent: expanded ? "space-between" : "center"
      }}
    >
      <div className="flex items-center gap-2">
        <div className="relative">
          <Zap className="h-4 w-4 text-icon-cyan" />
          <div className={clsx(
            "absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full",
            activeCount > 0 ? "bg-icon-cyan" : "bg-muted"
          )} />
        </div>
        <span className="text-sm font-medium text-icon-cyan whitespace-nowrap">
          {formatSpeedValue(speed)}
        </span>
        {!expanded && (
          <span className="text-xs text-muted-foreground">
            {activeCount > 0 ? `(${activeCount})` : ''}
          </span>
        )}
      </div>

      {/* Speed preset selector */}
      <div
        className={clsx(
          "transition-all duration-300 ease-in-out overflow-hidden",
          expanded ? "opacity-100 pointer-events-auto w-28 ml-2" : "opacity-0 pointer-events-none w-0 ml-0"
        )}
      >
        <Select value={selectedPreset} onValueChange={handlePresetChange as (value: string) => void}>
          <SelectTrigger className="w-28 h-8 text-sm bg-background/50 border border-border/50 text-foreground">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="bg-card border-border text-foreground">
            {Object.entries(speedLabels).map(([key, label]) => (
              <SelectItem
                key={key}
                value={key}
                className="hover:bg-muted focus:bg-muted text-foreground"
              >
                {label} {key !== "unlimited" && `(${presets[key as SpeedPresetName]} MB/s)`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}