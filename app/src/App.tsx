import DownloadManager from "./components/download-manager"
import { ToastProvider } from "./components/toast"

function App() {
  return (
    <ToastProvider>
      <div className="flex flex-col h-screen bg-background text-foreground overflow-hidden">
        <DownloadManager/>
      </div>
    </ToastProvider>
  )
}

export default App
