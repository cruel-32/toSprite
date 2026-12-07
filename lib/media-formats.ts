export const TIMELINE_EXTENSIONS = ['.mp4', '.webm', '.ogg', '.mov', '.avi', '.mkv', '.gif']
export const TIMELINE_MIME_TYPES = ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-msvideo', 'video/x-matroska', 'image/gif']
export function isTimelineFile(filename: string, mime: string) {
  const ext = /\.[^.]+$/.exec(filename)?.[0].toLowerCase()
  return TIMELINE_MIME_TYPES.includes(mime) || ((!mime || mime === 'application/octet-stream') && !!ext && TIMELINE_EXTENSIONS.includes(ext))
}
