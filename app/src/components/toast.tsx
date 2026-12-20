"use client"

import { useState, useCallback, createContext, useContext } from "react"
import { AnimatePresence, motion } from "motion/react"
import { CheckCircle, XCircle, AlertTriangle, Info, X } from "lucide-react"
import { cn } from "../lib/utils"

export type ToastType = "success" | "error" | "warning" | "info"

interface Toast {
  id: string
  type: ToastType
  message: string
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

  const dismiss = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const addToast = useCallback((type: ToastType, message: string) => {
    const id = Math.random().toString(36).substring(7)
    setToasts(prev => [...prev.slice(-3), { id, type, message }])
    // Auto-dismiss after 4 seconds
    setTimeout(() => dismiss(id), 4000)
  }, [dismiss])

  return (
    <ToastContext.Provider value={{ toast: addToast }}>
      {children}
      {/* Toast container */}
      <div
        className="fixed bottom-4 right-4 z-[200] flex flex-col gap-2 pointer-events-none"
        role="region"
        aria-live="polite"
        aria-label="Notifications"
      >
        <AnimatePresence initial={false}>
          {toasts.map(t => (
            <ToastItem key={t.id} toast={t} onDismiss={() => dismiss(t.id)} />
          ))}
        </AnimatePresence>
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
    success: "border-icon-green/30 bg-icon-green/10 text-icon-green",
    error: "border-destructive/30 bg-destructive/10 text-destructive",
    warning: "border-icon-amber/30 bg-icon-amber/10 text-icon-amber",
    info: "border-primary/30 bg-primary/10 text-primary",
  }

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 16, scale: 0.96 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 24, scale: 0.96, transition: { duration: 0.16 } }}
      transition={{ type: "spring", stiffness: 420, damping: 32, mass: 0.8 }}
      role={t.type === "error" ? "alert" : "status"}
      className={cn(
        "pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border backdrop-blur-lg shadow-2xl min-w-[280px] max-w-[400px]",
        colors[t.type]
      )}
      style={{ background: "rgba(8, 9, 12, 0.94)" }}
    >
      <Icon className="h-4 w-4 shrink-0" />
      <span className="text-sm font-medium flex-1 text-foreground">{t.message}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="text-muted-foreground hover:text-white shrink-0 p-0.5 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </motion.div>
  )
}
