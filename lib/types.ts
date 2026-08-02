export interface CropArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface FrameExtractSettings {
  startTime: number;
  endTime: number;
  fps: number;
  maxFrames: number;
}

export interface ChromaKeySettings {
  /** '#rrggbb' */
  color: string;
  /** 0-1. How close a pixel's color needs to be to `color` to be keyed out. */
  similarity: number;
  /** 0-1. Softness of the transition at the edge of the keyed region. */
  blend: number;
}

export interface OutputOptions {
  format: 'sprite' | 'zip';
  spriteColumns: number;
  spriteRows: number;
  imageFormat: 'png' | 'jpg';
  quality: number;
  removeBackground: boolean;
  backgroundRemovalMode: 'ai' | 'chromakey';
  /** 0-100. How aggressively to clean up the AI background-removal alpha matte. */
  backgroundRemovalStrength: number;
  chromaKey: ChromaKeySettings;
}

export interface ProcessingRequest {
  videoId: string;
  crop?: CropArea;
  frameSettings: FrameExtractSettings;
  outputOptions: OutputOptions;
}

export interface ProcessingResponse {
  success: boolean;
  downloadId?: string;
  error?: string;
  frameCount?: number;
}

export interface UploadResponse {
  success: boolean;
  videoId?: string;
  videoUrl?: string;
  duration?: number;
  width?: number;
  height?: number;
  error?: string;
}

export interface VideoMetadata {
  id: string;
  filename: string;
  duration: number;
  width: number;
  height: number;
  size: number;
}
