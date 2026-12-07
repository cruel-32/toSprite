# toSprite 로컬 stdio 개발 가이드

**운영 배포는 Docker 원격 MCP를 사용합니다.** `https://sprite.cloudish.cloud/mcp` 연결, Skill 다운로드, 프록시·인증 설정은 [Docker 배포 가이드](deployment.md)를 보세요. 아래 내용은 선택적인 로컬 개발·디버깅 모드에만 적용됩니다.

로컬 AI 클라이언트가 웹 화면을 열지 않고 이미지·영상 처리 기능을 사용하는 stdio 서버입니다. Next.js 서버 실행은 필요 없습니다. 웹과 FFmpeg/배경 제거 및 픽셀 기반 오브젝트 분리 코드를 공유합니다.

## 준비와 실행

- Node.js 22 이상, pnpm, `pnpm install`
- 영상 검사·추출 및 크로마키: PATH의 `ffmpeg`, `ffprobe` 또는 `FFMPEG_PATH`, `FFPROBE_PATH`에 지정한 실행 파일. 공백·한글 경로도 지원합니다.
- AI 배경 제거: IMG.LY/ONNX 의존성. 현재 Node 패키지에 포함된 로컬 모델 리소스를 사용합니다. 입력 이미지는 외부 서버로 전송하지 않습니다.
- 이미지 분리, PNG 시트 및 ZIP 생성은 FFmpeg 없이 실행됩니다.

```sh
pnpm mcp
```

이 명령은 대화형 화면 대신 stdin에서 MCP 요청을 기다립니다. stdout에는 프로토콜 메시지만 출력됩니다.

현재 Node 실행 파일과 프로젝트의 절대 경로를 담은 설정을 자동 생성할 수 있습니다.

```sh
pnpm mcp:config --output tmp/tosprite.mcp.json
```

`FFMPEG_PATH`, `FFPROBE_PATH`, `TOSPRITE_INPUT_ROOT`, `TOSPRITE_OUTPUT_DIR`를 설정한 상태에서 생성하면 해당 값도 포함됩니다. 생성한 JSON의 `mcpServers.tosprite` 항목을 사용하는 클라이언트 설정에 병합하세요. 생성기는 기존 클라이언트 설정을 자동 수정하지 않습니다.

Windows에서 시스템 설치 없이 [Gyan의 FFmpeg 배포본](https://www.gyan.dev/ffmpeg/builds/)을 풀어서 사용할 때는 다음처럼 지정합니다. 배포 페이지의 SHA-256과 내려받은 파일의 해시를 비교한 후 사용하세요.

```powershell
$env:FFMPEG_PATH = 'C:/tools/ffmpeg/bin/ffmpeg.exe'
$env:FFPROBE_PATH = 'C:/tools/ffmpeg/bin/ffprobe.exe'
pnpm mcp:config --output tmp/tosprite.mcp.json
```

MCP 클라이언트 설정 예시입니다. 경로를 실제 절대 경로로 교체하세요. `node`가 클라이언트 PATH에 없으면 실행 파일 절대 경로를 사용하세요. tsx 실행기와 서버에 절대 경로를 지정하므로 클라이언트의 작업 디렉터리에 의존하지 않습니다.

```json
{
  "mcpServers": {
    "tosprite": {
      "command": "node",
      "args": [
        "/absolute/path/toSprite/node_modules/tsx/dist/cli.mjs",
        "/absolute/path/toSprite/mcp/index.ts"
      ],
      "env": {
        "TOSPRITE_INPUT_ROOT": "/absolute/path/to/assets",
        "TOSPRITE_OUTPUT_DIR": "/absolute/path/to/outputs"
      }
    }
  }
}
```

Windows JSON 경로에는 `C:/work/toSprite/...`처럼 슬래시를 사용해도 됩니다. 입력 루트 기본값은 프로세스 작업 디렉터리, 출력 기본값은 `<입력 루트>/.tosprite-mcp`입니다. 입력은 실제 경로 기준으로 루트 내부 파일만 허용합니다. 원본은 복사해서 처리합니다.

## 도구

| 도구 | 입력 / 결과 |
| --- | --- |
| `inspect_asset` | `path` → 복사본 asset ID, 크기, 투명도 또는 영상 길이 |
| `extract_frames` | 영상 `assetId`, 초 단위 시작·종료, FPS, 최대 개수, crop → 작업 ID |
| `remove_background` | 이미지 `assetIds`, ai/chromakey 설정 → 작업 ID |
| `split_objects` | 이미지 `assetId`, 임계값·간격·최소 면적·패딩 → 작업 ID |
| `export_sprite` | 순서대로 나열한 `frames`, 열 수, 셀 크기, sprite/zip → 작업 ID |
| `get_job` | `jobId` → 상태, 성공 결과 또는 오류 |
| `preview_asset` | 이미지 `assetId` → 최대 768×768 MCP 이미지 콘텐츠 |

텍스트/구조화된 도구 응답은 `{ "result": ... }` 형태입니다. 처리 도구가 반환한 `result.jobId`로 `get_job`을 약 1초 간격으로 조회합니다. 성공하면 `result.result`에 작업 결과가 있습니다. 실패한 작업은 `error`를 확인하고 설정 또는 환경을 수정하세요.

이미지 작업 예:

1. `inspect_asset({"path":"characters.png"})`
2. `split_objects({"assetId":"반환된 ID","gapTolerance":0,"padding":1})`
3. `get_job({"jobId":"반환된 작업 ID"})` → `succeeded` 확인
4. 반환된 `objects`의 ID를 `preview_asset`로 확인
5. `export_sprite({"frames":[{"assetId":"첫 객체 ID"},{"assetId":"둘째 객체 ID"}],"columns":2})`
6. 작업 완료 후 실제 PNG 경로와 manifest 경로 전달

프레임은 기본적으로 가장 큰 원본 크기의 셀에 왼쪽 위 정렬됩니다. `offsetX/offsetY`는 음수도 가능하며, 셀을 벗어나면 잘립니다. 결과의 `clipped`를 확인하세요. PNG 시트와 ZIP 모두 투명도를 보존합니다. ZIP에는 프레임 PNG와 manifest.json이 있고, 출력 옆에도 JSON manifest를 저장합니다. 프레임 좌표는 왼쪽 위 기준이며 ZIP에서는 동일 프레임 배열을 시트로 배치할 때의 좌표입니다.

## 범위와 제한

- 로컬 stdio 전용입니다. 원격 HTTP 연결, 인증, 공개 다운로드 URL은 제공하지 않습니다.
- 파일 100MB, 이미지 3,200만 픽셀, 작업당 최대 256프레임/오브젝트, 대기·실행 작업 합계 16개입니다. PNG 시트 전체 또는 ZIP 프레임 합계도 3,200만 픽셀로 제한합니다.
- 작업은 순차 실행합니다. FFmpeg 추출/크로마키 실행 제한은 10분이며 AI 추론에는 별도 취소/시간 제한이 없습니다.
- 작업 상태와 asset ID는 메모리에 있어 서버 재시작 시 사라집니다. 출력 파일은 계속 남고 자동 삭제하지 않습니다. 작업이 끝난 후 출력 폴더를 관리하세요.
- 출력은 PNG/ZIP입니다. 웹 UI의 JPG 출력은 현재 MCP 범위에 포함되지 않습니다.
- MCP SDK 1.x의 stdio 및 tools API를 사용합니다. [공식 v1 문서](https://ts.sdk.modelcontextprotocol.io/)를 참고하세요.

## Skill과 검증

배포용 Skill은 [skills/tosprite/SKILL.md](../skills/tosprite/SKILL.md)입니다. 사용하는 AI 클라이언트의 Skill 디렉터리에 `tosprite` 폴더를 설치하세요. Skill 설치와 MCP 연결은 별개이며, 이 저장소 변경만으로 사용자 클라이언트 설정을 수정하지 않습니다.

```sh
pnpm test:mcp
pnpm test:mcp:ai
pnpm exec tsc --noEmit
pnpm build
pnpm test:web
```

`test:mcp`는 생성된 설정을 통한 실제 MCP 연결, 픽셀·투명도·프레임 순서·복제·음수 위치·ZIP 내용, 입력 경계 및 오류를 확인합니다. FFmpeg와 ffprobe가 있으면 합성 영상 추출·크로마키와 웹용 시트·JPG ZIP 생성도 확인하고, 없으면 해당 테스트만 건너뜁니다.

`test:mcp:ai`는 별도의 선택 실행 테스트로, 다른 작업 디렉터리에서 MCP를 시작해 실제 ONNX 추론을 검증합니다. 기본 테스트에서 실행하지 않습니다. 테스트 결과는 git에서 제외한 `tmp/`에 남습니다. 추론 성공은 모든 이미지의 분리 품질을 보장하지 않습니다. 특히 복잡한 UI 시트에서는 패널 내부와 아이콘까지 제거될 수 있으므로 `preview_asset`으로 반드시 결과를 확인하세요.

Windows에서는 서로 다른 Sharp/libvips가 동시에 로드되면 네이티브 충돌이 발생할 수 있어, `pnpm-workspace.yaml`에서 IMG.LY의 Sharp 버전을 앱과 통일했습니다. 의존성 업데이트 시 AI 테스트도 실행하세요.

`test:web`는 빌드된 웹 서버를 임시 포트에서 시작해 HTML/CSS, 편집 화면, 업로드, 미리보기, 시트·ZIP 다운로드를 확인한 뒤 서버를 종료합니다. FFmpeg와 ffprobe가 필요하며 앞서 `pnpm build`를 실행해야 합니다.
