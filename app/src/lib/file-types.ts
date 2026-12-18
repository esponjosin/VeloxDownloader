// Velox V2 - File types matching the Electron original
export type FileStatus = string

export interface FileItem {
  id: string
  filename: string
  url: string
  referrer: string
  size: number
  downloaded: number
  progress: number
  remaining: number | null
  speed: number | null
  status: string
  added: Date
  type: "image" | "document" | "video" | "audio" | "other" | "compressed"
  path: string
}

export type FilterType =
  | "all"
  | "completed"
  | "in-progress"
  | "paused"
  | "error"
  | "document"
  | "image"
  | "video"
  | "audio"
  | "compressed"
export interface Queue {
  id: string
  name: string
  fileIds: string[]
}
