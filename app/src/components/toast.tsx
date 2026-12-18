"use client"

import { useState, useCallback, createContext, useContext } from "react"
import { CheckCircle, XCircle, AlertTriangle, Info, X } from "lucide-react"
import { cn } from "../lib/utils"

export type ToastType = "success" | "error" | "warning" | "info"

interface Toast {
  id: string
  type: ToastType
  message: string
  exiting?: boolean
}

interface ToastContextType {
  toast: (type: ToastType, message: string) => void
}

const ToastContext = createContext<ToastContextType>({ toast: () => {} })

export function useToast() {
  return useContext(ToastContext)
}

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const addToast = useCallback((type: ToastType, message: string) => {
    const id = Math.random().toString(36).substring(7)
    setToasts(prev => [...prev, { id, type, message }])
    // Auto-dismiss after 4 seconds
    setTimeout(() => {
      setToasts(prev => prev.map(t => t.id === id ? { ...t, exiting: true } : t))
      setTimeout(() => {
        setToasts(prev => prev.filter(t => t.id !== id))
      }, 200)
    }, 4000)
  }, [])

  return (
    <ToastContext.Provider value={{ toast: addToast }}>
      {children}
      {/* Toast container */}
      <div className="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none">
        {toasts.map(t => (
          <ToastItem key={t.id} toast={t} onDismiss={() => {
            setToasts(prev => prev.map(x => x.id === t.id ? { ...x, exiting: true } : x))
            setTimeout(() => setToasts(prev => prev.filter(x => x.id !== t.id)), 200)
          }} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

function ToastItem({ toast: t, onDismiss }: { toast: Toast, onDismiss: () => void }) {
  const icons = {
    success: CheckCircle,
    error: XCircle,
    warning: AlertTriangle,
    info: Info,
  }
  const Icon = icons[t.type]

  const colors = {
    success: "border-icon-cyan/30 bg-icon-cyan/10 text-icon-cyan",
    error: "border-icon-purple/30 bg-icon-purple/10 text-icon-purple",
    warning: "border-yellow-500/30 bg-yellow-500/10 text-yellow-400",
    info: "border-primary/30 bg-primary/10 text-primary",
  }

  return (
    <div
      className={cn(
        "pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border backdrop-blur-lg shadow-2xl min-w-[280px] max-w-[400px]",
        "animate-slide-up transition-all duration-200",
        t.exiting && "opacity-0 translate-x-4",
        colors[t.type]
      )}
      style={{ background: "rgba(22, 24, 28, 0.92)" }}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="text-sm font-medium flex-1">{t.message}</span>
      <button onClick={onDismiss} className="text-muted-foreground hover:text-white shrink-0 p-0.5">
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}
