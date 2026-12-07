import { readdir, readFile, rm } from 'fs/promises'
import path from 'path'

const UPLOAD_DIR = process.env.UPLOAD_DIR || '/tmp/uploads'
const UPLOAD_TTL_MS = (Number(process.env.UPLOAD_TTL_HOURS) || 24) * 60 * 60 * 1000

/**
 * Deletes uploaded videos (and their metadata) whose uploadedAt timestamp
 * is older than UPLOAD_TTL_HOURS. Metadata files are the source of truth
 * for age since the video itself carries no timestamp we can trust.
 */
export async function cleanupExpiredUploads(now = Date.now()): Promise<void> {
  let entries: string[]
  try {
    entries = await readdir(UPLOAD_DIR)
  } catch {
    return
  }

  const metadataFiles = entries.filter((f) => f.endsWith('.json'))

  for (const metadataFile of metadataFiles) {
    const metadataPath = path.join(UPLOAD_DIR, metadataFile)
    try {
      const metadata = JSON.parse(await readFile(metadataPath, 'utf-8'))
      const uploadedAt = new Date(metadata.uploadedAt).getTime()
      if (!uploadedAt || now - uploadedAt < UPLOAD_TTL_MS) continue

      if (metadata.filepath) {
        await rm(metadata.filepath, { force: true })
      }
      if (metadata.playbackPath) await rm(metadata.playbackPath, { force: true })
      await rm(metadataPath, { force: true })
    } catch (err) {
      console.error(`업로드 정리 실패 (${metadataFile}):`, err)
    }
  }
}
