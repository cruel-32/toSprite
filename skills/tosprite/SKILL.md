---
name: tosprite
description: Use the hosted toSprite MCP service to convert uploaded videos and images into transparent sprite sheets, frame ZIPs, or separated PNG objects. Use for sprite extraction and asset preparation, not generating new artwork.
---

# toSprite

Connect to `https://sprite.cloudish.cloud/mcp` using Streamable HTTP with the operator-provided `Authorization: Bearer ...` header. The client must support custom Bearer headers; this service does not implement OAuth discovery. Do not invent credentials or put API keys in prompts, URLs or shared configuration examples. If disconnected, direct the user to `https://sprite.cloudish.cloud/ai`. Installing this skill does not establish the MCP connection.

The MCP runs on a remote Docker server, so client filesystem paths are inaccessible there. For files up to 8 MB, call `upload_asset` with a filename and base64 bytes. For larger files up to 100 MB, POST raw bytes to `https://sprite.cloudish.cloud/mcp/uploads` using the client's HTTP/file-upload capability. Send the same Bearer key, `Mcp-Session-Id` from MCP initialization, `Content-Type: application/octet-stream`, and `X-Filename` containing a URL-encoded UTF-8 filename. Keep that same MCP session for subsequent calls. If the client cannot expose its session ID or upload files, use a smaller input through `upload_asset` or explain the client limitation.

Use returned asset IDs, never server paths. `inspect_asset` accepts an asset ID, reports dimensions/duration/transparency, and renews signed download URLs. Sessions are isolated and expire after 24 hours of inactivity by default, on explicit termination, or server restart. Handles cannot be recovered afterward. Download required outputs before ending the session.

For video or animated GIF, inspect duration and dimensions, then use `extract_frames` with the requested time range, FPS and crop. GIF uploads are classified as `video`; process their timeline rather than treating them as a single still image. Extraction reads one animation cycle and preserves source transparency. Start with a small representative range when settings are uncertain. Frame count is capped at 256 per call; divide longer sequences if needed.

Processing tools return `result.jobId`. Poll `get_job` about once a second until `result.status` becomes `succeeded` or `failed`; a queued response is not a completed artifact. On success, processing output is under `result.result`; use its `frames` or `objects` IDs next. On failure, address the reported cause rather than repeating unchanged calls.

For a uniform background, prefer `remove_background` with `chromakey` and an observed background color. For complex backgrounds, use `ai`; the Node server uses model resources bundled with IMG.LY. Preview a representative result before processing many frames. On UI asset sheets, AI may erase panel interiors or small icons along with the background: inference success alone does not establish usable asset quality.

For an object sheet, remove opaque background before `split_objects`. This groups connected pixels, not semantic objects. Increase `alphaThreshold` to reject faint connections; reduce `gapTolerance` to keep nearby objects separate; increase `minArea` to ignore specks. If parts of one object split apart, increase `gapTolerance` cautiously. Returned bounds refer to the source image.

Use `preview_asset` to inspect results. Do not claim visual inspection if the client cannot display image content. Preserve a consistent cell size and alignment across animation frames; independently cropping each pose can cause jitter.

`export_sprite` takes frames in playback order; repeat an ID to duplicate a frame and omit an ID to remove it. Offsets are pixels within fixed cells, with top-left placement by default. Content outside a cell is clipped: inspect the returned `clipped` flags and adjust offsets or cell dimensions when needed. PNG preserves alpha. ZIP contains PNG frames and a JSON manifest; sprite output has a sidecar JSON manifest. Manifest rectangles use top-left coordinates.

Deliver the actual `downloadUrl` and `manifestUrl` returned by tools with frame count, cell dimensions and layout. Signed links allow download without an API key and expire after 15 minutes or session termination. Treat them as private access links. Renew asset links with `inspect_asset`; repeat `get_job` to refresh manifest links while the session exists. Remote mode does not expose local filesystem paths.

For an explicitly configured local stdio server, discover its tool schemas: local `inspect_asset` instead accepts a path, and outputs are local paths. Do not apply remote upload instructions to that mode.
