/**
 * Velox Downloader V2 - Type Definitions
 * Native Messaging Type System
 */

// Message Types
export type MessageType = 'new_download' | 'context_download' | 'check_connection' | 'get_status' | 'media_detected';

export interface VeloxMessage<T = unknown> {
  type: MessageType;
  payload: T;
}

// Download Payload
export interface DownloadPayload {
  url: string;
  referrer?: string;
  filename?: string;
  headers?: Record<string, string>;
}

// Context Menu Payload
export interface ContextPayload {
  url: string;
  pageUrl?: string;
  mediaType?: 'link' | 'image' | 'video' | 'audio';
  selectionText?: string;
}

// Connection Check Payload
export interface ConnectionPayload {
  timestamp: number;
}

// Response Types
export interface VeloxResponse {
  success: boolean;
  message?: string;
  data?: unknown;
  error?: string;
}

// Media detection payload from content script
export interface DetectedMediaItem {
  url: string;
  type: 'video' | 'audio' | 'hls' | 'dash' | 'unknown';
  mimeType?: string;
  filename?: string;
  pageUrl: string;
  pageTitle: string;
  size?: { width?: number; height?: number };
  duration?: number;
  thumbnail?: string;
}

export interface MediaDetectedPayload {
  media: DetectedMediaItem[];
  pageUrl: string;
  pageTitle: string;
}

// Connection Status
export type ConnectionState = 'connected' | 'disconnected' | 'error';

export interface ConnectionStatus {
  state: ConnectionState;
  lastCheck: number;
  version?: string;
  error?: string;
}

// Storage Types
export interface VeloxSettings {
  enabled: boolean;
  autoCancel: boolean;
  showNotifications: boolean;
  maxConcurrent: number;
}

export interface VeloxStorage {
  settings: VeloxSettings;
  connectionStatus: ConnectionStatus;
  activeDownloads: number;
}

// Download Event Data
export interface VeloxDownloadEvent {
  id: number;
  url: string;
  referrer?: string;
  filename?: string;
  mimeType?: string;
  fileSize?: number;
  state: 'in_progress' | 'interrupted' | 'complete';
  startedAt?: number;
}

// Native Message Options
export interface NativeMessageOptions {
  application: string;
  message: VeloxMessage;
}