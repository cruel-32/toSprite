export type TrimVideoFormat = 'mp4' | 'webm' | 'mov' | 'gif';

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

/** One position in the final sequence: which preview frame to use, and how far
 * to shift its content within the frame canvas (source pixels). The same
 * frameIndex can appear more than once (duplication) — each occurrence gets
 * its own independent offset. */
export interface SpriteFrameItem {
  frameIndex: number;
  offsetX: number;
  offsetY: number;
}

export interface ProcessingRequest {
  videoId: string;
  crop?: CropArea;
  frameSettings: FrameExtractSettings;
  outputOptions: OutputOptions;
  /** If set (together with frameSequence), skips re-extracting from the source
   * video and instead composites/zips these already-extracted preview frames,
   * in the given order (with per-item offsets applied) — see /api/preview. */
  previewId?: string;
  frameSequence?: SpriteFrameItem[];
}

export interface PreviewRequest {
  videoId: string;
  crop?: CropArea;
  frameSettings: FrameExtractSettings;
  removeBackground: boolean;
  backgroundRemovalMode: 'ai' | 'chromakey';
  backgroundRemovalStrength: number;
  chromaKey: ChromaKeySettings;
}

export interface PreviewResponse {
  success: boolean;
  previewId?: string;
  frameCount?: number;
  frameUrls?: string[];
  error?: string;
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
  sourceFormat?: 'video' | 'gif';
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
