import { MotionConfig } from "motion/react"
import DownloadManager from "./components/download-manager"
import { ToastProvider } from "./components/toast"

function App() {
  return (
    <MotionConfig reducedMotion="user">
      <ToastProvider>
        <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden">
          <DownloadManager/>
        </div>
      </ToastProvider>
    </MotionConfig>
  )
}

export default App
