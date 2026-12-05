# CLAUDE.md

이 저장소(Fluorite)에서 Claude Code가 따를 지침입니다.

## 언어와 말투
- 모든 답변과 설명은 한국어로 작성합니다. 영어로 답하지 않습니다. 코드, 명령어, 파일명, 에러 메시지는 원문 그대로 둡니다.
- 결과를 먼저 짧게 알리고, 필요할 때만 자세히 설명합니다.
- 코드 주석은 한국어로 씁니다.
- 시각은 한국 시간(KST)으로 알립니다.

## 작업 환경
- 사용자의 PC는 Windows입니다. 경로는 Windows 형식(`C:\Users\...`)을 기준으로 안내합니다.

## 프로젝트 구조
- Fluorite: 마크다운·LaTeX 노트 앱. Electron(Windows), Capacitor(Android), 웹 앱(PWA, iPhone 등)이 같은 코드(`js/`, `css/`)를 씁니다.
- 마크다운 문법: `js/syntax.js` (앱·웹·배포 사이트·안내서가 함께 씀).
- 배포 사이트: `site/` → `node tools/build-site.js` → `dist/pages/`
  - 안내서: `tools/build-guide.js` 가 `docs/사용 설명서.md` 와 `Fluorite 문법 정리.md` 를 장(`##`)마다 `dist/pages/guide/` 페이지로 만듭니다. 설명서를 고치면 안내서도 함께 바뀝니다.
  - 웹 앱: `tools/build-web.js` → `dist/pages/app/`
  - 주소: https://2718challenger.github.io/fluorite/ (웹 앱은 `/app/`, 안내서는 `/guide/`)
- CI(`.github/workflows/build.yml`): main 에 올라가면 Windows 설치 파일·Android APK·웹 zip 을 `v<버전>` 릴리스에 올리고, 사이트를 `gh-pages` 브랜치에 덮어씁니다.
- 버전은 `package.json` 의 `version` 하나로 정합니다. 앱 자동 업데이트는 이 저장소의 GitHub Releases 를 봅니다.

## 테스트
- `npm test` – CommonMark·Fluorite 문법
- `node test/site.test.js` – 배포 사이트와 안내서 (Playwright)
- 그 밖에 `test:web`, `test:app`, `test:e2e`, `test:mobile`
- 코드를 바꾸면 관련 테스트를 돌려 확인한 뒤 완료라고 알립니다. 확인하지 못한 부분은 추측하지 않고 확인하지 못했다고 말합니다.

## 파일 작업 원칙
- 원본 파일은 직접 덮어쓰지 않고 복사본이나 새 파일에 결과를 만듭니다. 원본을 고치라고 요청받으면 그때 수정합니다.
- 파일을 삭제하거나 크게 바꾸기 전에 먼저 확인합니다.
- 비밀번호, API 키, 토큰, 서명 키(keystore) 등 민감 정보는 저장소에 커밋하지 않습니다. Android 서명 정보는 저장소 Secrets(`ANDROID_KEYSTORE_BASE64` 등)에만 둡니다.

## Git 규칙
- 작업을 마치면 묻지 않고 작업 브랜치에 커밋하고 push 합니다.
- 기본 브랜치(main)에 직접 커밋하지 않고 `claude/<주제>` 브랜치를 만듭니다.
- 이어서 묻지 않고 PR 을 만들고, PR 머리 커밋의 CI(windows·android·web)가 모두 통과하면 병합합니다. 병합한 뒤 릴리스와 배포 결과를 확인해 알립니다.
- 커밋 메시지는 한국어로, 무엇을 왜 바꿨는지 한 줄 요약부터 적습니다.
- 커밋, PR, 코드에 AI 모델 이름을 적지 않습니다.
