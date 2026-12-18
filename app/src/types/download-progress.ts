export interface DownloadProgress {
  id: string;
  progress: number; // 0-100
  downloaded: number; // bytes
  total: number; // bytes
  speed: number; // bytes/sec
  remaining: number; // seconds
  status: string;
}
