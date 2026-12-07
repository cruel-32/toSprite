/** Explicit paths let desktop MCP clients work without inheriting a shell PATH. */
export const ffmpegPath = () => process.env.FFMPEG_PATH || 'ffmpeg'
export const ffprobePath = () => process.env.FFPROBE_PATH || 'ffprobe'
