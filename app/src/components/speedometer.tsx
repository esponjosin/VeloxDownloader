"use client"

import { useEffect, useState, useRef, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { motion } from 'motion/react'
import { invoke } from '@tauri-apps/api/core'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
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

const DEFAULT_PRESETS: Record<SpeedPresetName, number> = {
  slow: 1,
  medium: 2,
  fast: 5,
  unlimited: 0
}

export default function SpeedWidget({ entries, onSpeedChange }: SpeedWidgetProps) {
  const [speed, setSpeed] = useState(0)
  const [selectedPreset, setSelectedPreset] = useState<SpeedPresetName>("unlimited")
  const [presets, setPresets] = useState<Record<SpeedPresetName, number>>(DEFAULT_PRESETS)
  const [expanded, setExpanded] = useState(false)
  const leaveTimeout = useRef<ReturnType<typeof setTimeout> | null>(null)
  const { t } = useTranslation()

  // Fetch config on mount
  useEffect(() => {
    const fetchConfig = async () => {
      try {
        const result = await invoke<{ code: number; config?: { selectedPreset?: string; speedPresets?: Record<string, number> } }>('get_config')
        if (result?.code === 1 && result.config) {
          const preset = result.config.selectedPreset ?? ""
          const validPreset: SpeedPresetName = ["slow", "medium", "fast", "unlimited"].includes(preset)
            ? preset as SpeedPresetName
            : "unlimited"
          setSelectedPreset(validPreset)
          if (result.config.speedPresets) {
            setPresets({
              slow: result.config.speedPresets.slow ?? DEFAULT_PRESETS.slow,
              medium: result.config.speedPresets.medium ?? DEFAULT_PRESETS.medium,
              fast: result.config.speedPresets.fast ?? DEFAULT_PRESETS.fast,
              unlimited: result.config.speedPresets.unlimited ?? DEFAULT_PRESETS.unlimited,
            })
          }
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

  const presetLabel = (key: SpeedPresetName): string => {
    switch (key) {
      case "slow": return t('speed.slow')
      case "medium": return t('speed.medium')
      case "fast": return t('speed.fast')
      case "unlimited": return t('speed.unlimited')
    }
  }

  const handlePresetChange = async (value: string) => {
    const validPreset: SpeedPresetName = ["slow", "medium", "fast", "unlimited"].includes(value)
      ? value as SpeedPresetName
      : "unlimited"
    setSelectedPreset(validPreset)
    const limitBytes = validPreset === "unlimited" ? 0 : presets[validPreset] * 1024 * 1024
    try {
      await invoke('update_config', { key: 'selectedPreset', value: validPreset })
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
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: "spring", stiffness: 420, damping: 36, mass: 0.8 }}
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
          <motion.div
            className={clsx(
              "absolute -top-0.5 -right-0.5 w-2 h-2 rounded-full",
              activeCount > 0 ? "bg-icon-cyan" : "bg-muted"
            )}
            animate={activeCount > 0 ? { scale: [1, 1.35, 1], opacity: [1, 0.65, 1] } : { scale: 1, opacity: 1 }}
            transition={activeCount > 0 ? { repeat: Infinity, duration: 1.6, ease: "easeInOut" } : { duration: 0.2 }}
          />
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
        <Select value={selectedPreset} onValueChange={handlePresetChange}>
          <SelectTrigger className="w-28 h-8 text-sm bg-background/50 border border-border/50 text-foreground">
            <span className="text-xs font-mono text-foreground truncate">
              {presetLabel(selectedPreset)}
            </span>
          </SelectTrigger>
          <SelectContent className="bg-card border-border text-foreground">
            {Object.entries(presets).map(([key, mbps]) => {
              const presetKey = key as SpeedPresetName
              return (
                <SelectItem
                  key={key}
                  value={presetKey}
                  className="hover:bg-muted focus:bg-muted text-foreground"
                >
                  {presetLabel(presetKey)} {presetKey !== "unlimited" && `(${mbps} MB/s)`}
                </SelectItem>
              )
            })}
          </SelectContent>
        </Select>
      </div>
    </motion.div>
  )
}
