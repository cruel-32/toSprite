# Docker 운영 배포: sprite.cloudish.cloud

웹과 MCP를 같은 Docker 이미지의 별도 컨테이너로 실행합니다. 웹은 3003, MCP는 3004를 사용하며 기존 HTTPS 프록시에서 경로를 나눕니다.

| 공개 주소 | 목적 | 컨테이너 |
| --- | --- | --- |
| `https://sprite.cloudish.cloud/` | 기존 웹 앱 | app:3003 |
| `https://sprite.cloudish.cloud/ai` | AI 연결·Skill 안내 | app:3003 |
| `https://sprite.cloudish.cloud/downloads/tosprite-skill.zip` | 설치용 Skill ZIP | app:3003 |
| `https://sprite.cloudish.cloud/downloads/tosprite/SKILL.md` | Skill 원문 | app:3003 |
| `https://sprite.cloudish.cloud/mcp` | Streamable HTTP MCP | mcp:3004 |
| `https://sprite.cloudish.cloud/mcp/uploads` | 인증된 원본 업로드 | mcp:3004 |
| `https://sprite.cloudish.cloud/mcp/assets/...` | 서명된 결과 다운로드 | mcp:3004 |

## 서버에 한 번 설정할 내용

기존 서버의 프로젝트 디렉터리에서 `.env.example`을 참고해 `.env`를 작성하세요. `.env`는 git과 Docker 빌드에서 제외됩니다. API 키는 아래 명령으로 생성해 `.env`에 넣고, 공유할 AI 클라이언트에만 전달하세요.

```sh
openssl rand -hex 32
```

```dotenv
MCP_PUBLIC_URL=https://sprite.cloudish.cloud
MCP_API_KEY=생성한_랜덤_키
MCP_PORT=3004
MCP_MAX_SESSIONS=8
MCP_SESSION_TTL_HOURS=24
```

키가 없으면 Compose가 명시적인 오류로 중단하고, 32자 미만이면 MCP 프로세스가 시작되지 않습니다. **변경사항을 서버에 반영하기 전에 `.env`를 준비**해야 합니다.

## GitHub Actions 배포와 서버 수정사항

자동 배포는 서버 작업 폴더에서 `git pull`을 실행하지 않습니다. `git fetch`로 가져온 **해당 Actions 실행의 커밋 SHA**를 `git archive`로 별도 릴리스 디렉터리(`/home/cshee8508/tosprite-releases/<SHA>.*`)에 풀고 빌드합니다. 서버의 수정된 Dockerfile, 소스, lockfile, 미추적 파일은 그대로 보존됩니다. 서버 전용 수정사항을 새 배포에 적용하려면 저장소에 검토·반영해야 하며 자동으로 덮어 섞지 않습니다.

환경 설정은 기존 `/home/cshee8508/toSprite/.env`에서 읽고, Compose 프로젝트 이름은 기존 작업 폴더 이름을 소문자로 바꾼 `tosprite`로 유지하여 기존 볼륨을 재사용합니다. 원래 다른 `COMPOSE_PROJECT_NAME`으로 배포했다면 배포 셸에 같은 값을 지정하세요. `docker compose ls`로 기존 이름을 확인할 수 있습니다.

빌드에 실패하면 실행 중 컨테이너를 교체하지 않습니다. 기동 후 healthcheck까지 성공하면 `tosprite-releases/current` 링크를 갱신합니다. 기동 단계 실패 시 자동 롤백은 하지 않으며 이전 릴리스는 남겨 둡니다. 필요하면 이전 릴리스 경로와 동일한 `--project-name tosprite --env-file /home/cshee8508/toSprite/.env`를 지정하여 Compose를 실행하세요. 릴리스 디렉터리는 자동 삭제하지 않습니다.

지금 보고된 merge 오류는 수정된 워크플로가 포함된 **새 커밋을 push**하면 새 절차로 배포됩니다. 예전 실패한 커밋의 Actions를 다시 실행하면 예전 `git pull` 절차가 사용되므로 해결되지 않습니다. `git reset --hard`나 `git clean`은 필요하지 않습니다.

기존 `sprite.cloudish.cloud` HTTPS 서버 설정에 [Nginx 경로 예제](../deploy/nginx-mcp.conf)를 추가합니다. 기존 TLS 설정과 `/`의 웹 프록시는 유지하세요. 이 예제는 호스트에서 실행하는 Nginx 기준이며 MCP 포트는 localhost에만 바인딩됩니다. 프록시가 컨테이너라면 같은 Docker 네트워크에 연결하고 upstream을 `http://mcp:3004`로 바꾸세요.

프록시는 `/mcp`와 `/mcp/` 경로를 그대로 전달해야 합니다. `Host`, `Authorization`, `Mcp-Session-Id`, `MCP-Protocol-Version`, `Origin` 헤더를 보존하고, SSE 버퍼링을 비활성화합니다. 파일 업로드 제한은 100 MB입니다. 다른 브라우저 기반 클라이언트의 Origin이 필요하면 `MCP_ALLOWED_ORIGINS`에 정확한 origin을 쉼표로 구분해 넣습니다. wildcard는 사용하지 않습니다.

```sh
docker compose config --quiet
docker compose up -d --build
docker compose ps
curl -f http://127.0.0.1:3004/health
```

Nginx 설정 검증 후 해당 서버의 운영 방식으로 reload하세요. 현재 저장소 작업은 파일 준비까지만 수행하며 원격 서버나 프록시 설정을 자동 변경하지 않습니다.

## AI 클라이언트 연결

Streamable HTTP와 사용자 지정 Authorization 헤더를 지원하는 클라이언트 설정 예입니다. 실제 키를 공개 저장소에 넣지 마세요.

```json
{
  "mcpServers": {
    "tosprite": {
      "url": "https://sprite.cloudish.cloud/mcp",
      "headers": { "Authorization": "Bearer YOUR_API_KEY" }
    }
  }
}
```

이 버전은 운영자 발급 Bearer 키 방식이며 OAuth 서버/사용자 계정 시스템을 제공하지 않습니다. OAuth 전용 MCP 클라이언트는 직접 연결할 수 없습니다. 서버는 SDK 1.x의 2025 계열 Streamable HTTP 및 세션 프로토콜을 사용합니다.

Skill ZIP을 내려받아 `tosprite` 폴더를 클라이언트의 Skill 폴더에 설치합니다. ZIP 안에는 `tosprite/SKILL.md`가 들어 있습니다. 빌드와 개발 서버 실행 시 원본 Skill에서 다운로드 파일을 자동 생성하므로 별도 파일 서버가 필요 없습니다. Skill에는 API 키가 포함되지 않습니다.

## 업로드와 결과 받기

원격 도구는 서버 경로를 입력으로 받지 않습니다.

- `upload_asset`: filename과 base64로 최대 8 MB 업로드 → asset ID.
- `inspect_asset`: 해당 세션의 asset ID 검사, 다운로드 링크 갱신.
- `extract_frames`, `remove_background`, `split_objects`, `export_sprite`: 작업 ID 반환.
- `get_job`: queued/running/succeeded/failed 상태와 처리 결과.
- `preview_asset`: MCP 이미지 콘텐츠로 결과 확인.

8 MB 초과 파일은 MCP initialize 응답의 `Mcp-Session-Id`를 유지하고, 최대 100 MB 원본 바이트를 HTTP로 올립니다. 아래 토큰과 세션 ID는 예시 자리표시자입니다.

```sh
curl --request POST 'https://sprite.cloudish.cloud/mcp/uploads' \
  --header 'Authorization: Bearer YOUR_API_KEY' \
  --header 'Mcp-Session-Id: YOUR_SESSION_ID' \
  --header 'Content-Type: application/octet-stream' \
  --header 'X-Filename: clip.mp4' \
  --data-binary '@clip.mp4'
```

한글 파일명은 `X-Filename`에 UTF-8 URL 인코딩해서 보냅니다. 다른 세션으로 업로드하면 원래 세션에서 사용할 수 없습니다. HTTP 업로드 응답과 일반 도구 응답은 `{ "result": ... }`이며, `get_job` 성공 결과는 `result.result`에 있습니다.

GIF도 업로드 가능하며 `kind: video`로 반환합니다. `extract_frames`로 시간 구간·FPS·크롭을 지정하면 원본 GIF의 한 주기에서 투명 PNG를 추출합니다. 웹 편집기는 재생·탐색용 WebM을 만들지만 실제 프레임 추출은 원본 GIF에서 수행합니다.

출력에는 컨테이너 경로 대신 `downloadUrl`과 `manifestUrl`이 포함됩니다. 링크는 15분 유효하고 API 키 없이 다운로드되므로 개인 접근 링크로 취급하세요. `inspect_asset` 또는 완료된 작업의 `get_job`을 다시 호출하면 갱신됩니다. ZIP에는 PNG 프레임과 manifest.json이 포함됩니다.

## 저장·수명·운영 범위

- 요청마다 Bearer 키를 확인하고 Host/Origin을 검사합니다. 세션별 자산과 작업을 격리합니다. 키를 가진 클라이언트는 신규 세션과 처리 작업을 만들 수 있으므로 신뢰하는 사용자에게만 발급하세요.
- MCP는 단일 인스턴스로 실행합니다. `/data` 볼륨을 여러 MCP 프로세스가 공유하거나 복제하면 안 됩니다. 처리 작업은 인스턴스 전체에서 순차 실행합니다.
- 최대 8개 세션(설정 가능), 세션당 업로드 256개/512 MB, 작업당 256프레임, 출력 최대 3,200만 픽셀입니다. 실패한 업로드도 이미 사용한 업로드 할당량에 포함될 수 있습니다.
- 세션은 기본 24시간 비활동 후 정리합니다. 진행 중 작업은 정리 대상에서 제외합니다. `DELETE /mcp`로 종료하면 해당 세션 파일도 작업 종료 후 삭제합니다.
- 세션 메타데이터는 메모리에 있습니다. **재시작·재배포 시 세션을 복구하지 않으며**, 시작할 때 전용 세션 디렉터리의 남은 파일을 정리합니다. `/data` 볼륨은 실행 중 임시 파일 저장용이지 영구 자산 저장소가 아닙니다. 결과는 세션 종료 전에 내려받아 보관하세요.
- 웹 업로드/출력 볼륨과 MCP 볼륨은 별개입니다. MCP 세션 파일이 기존 웹 다운로드 API로 노출되지 않습니다.
- 컨테이너에 FFmpeg/ffprobe와 ONNX 런타임 의존성이 포함됩니다. AI 모델은 설치된 Node 패키지의 로컬 리소스를 사용합니다.

## 검증

```sh
pnpm test:mcp:http
pnpm test:mcp
pnpm test:mcp:ai
pnpm build
pnpm test:web
```

HTTP 테스트는 실제 SDK 클라이언트로 인증·파일 업로드·세션 격리·만료·PNG/ZIP 다운로드·서명 위변조를 검증합니다. 웹 테스트는 Skill ZIP과 원문 다운로드도 검증합니다. 로컬 stdio 개발 방법은 [로컬 개발 가이드](mcp.md)를 참고하세요.
