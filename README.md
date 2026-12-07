# Video to Sprite Converter

A Next.js web application that converts video files to sprite sheets or individual frames.

## AI / MCP integration

The Docker deployment serves a remote MCP at `https://sprite.cloudish.cloud/mcp`
and a downloadable Skill at `https://sprite.cloudish.cloud/ai`. AI clients upload
assets, process them, and receive signed download links. See the
[Docker deployment guide](docs/deployment.md) for the required API key and proxy
setup before deploying. Local stdio remains available for development via `pnpm mcp`.

## Features

- **Video Upload**: Drag & drop or click to upload videos up to 100MB
- **Animated GIF**: Upload GIFs to the same editor, seek/crop their timeline, and export transparent frames or sprite sheets. Playback uses a WebM preview; extraction uses the original GIF.
- **Video Editor**: Preview video with custom playbar controls
- **Frame Navigation**: Step through frames one by one
- **Crop Settings**: Optionally crop a specific region of the video
- **Frame Extraction**: Configure FPS, time range, and max frames
- **Output Options**: Generate sprite sheets or ZIP archives
- **Docker Support**: Runs in a Docker container with FFmpeg included

## Tech Stack

- **Runtime**: Node.js 24+
- **Package Manager**: pnpm 9.15+
- **Frontend**: Next.js 15 (App Router) + React 19
- **UI**: shadcn/ui + Tailwind CSS
- **Video Processing**: FFmpeg
- **Container**: Docker Compose

## Getting Started

### Local Development

1. Install dependencies:
   ```bash
   pnpm install
   ```

2. Run the development server:
   ```bash
   pnpm dev
   ```

3. Open [http://localhost:3000](http://localhost:3000) in your browser

**Note**: FFmpeg must be installed on your system for video processing to work.

### Docker

1. Build and run with Docker Compose:
   ```bash
   docker-compose up --build
   ```

2. Open [http://localhost:3000](http://localhost:3000) in your browser

## Usage

1. **Upload**: Upload a video file (MP4, WebM, OGG, MOV, AVI, MKV)
2. **Configure**: Use the editor to:
   - Preview the video and navigate to specific frames
   - Set start and end times for extraction
   - Configure FPS and maximum frames
   - Optionally set a crop region
   - Choose output format (sprite sheet or ZIP)
3. **Generate**: Click the generate button to process the video
4. **Download**: Download the resulting sprite sheet or ZIP archive

## Keyboard Shortcuts

- **Space**: Play/Pause
- **Left Arrow**: Previous frame
- **Right Arrow**: Next frame
- **Shift + Left Arrow**: Go to start
- **Shift + Right Arrow**: Go to end

## API Endpoints

- `POST /api/upload`: Upload a video file
- `GET /api/upload/[id]`: Stream uploaded video
- `POST /api/process`: Process video and generate output
- `GET /api/download/[id]`: Download processed result

## Configuration

Environment variables (can be set in `.env.local`):

- `UPLOAD_DIR`: Directory for uploaded videos (default: `/tmp/uploads`)
- `OUTPUT_DIR`: Directory for processed output (default: `/tmp/output`)
- `MAX_FILE_SIZE`: Maximum upload size in bytes (default: `104857600` = 100MB)

## License

ISC
