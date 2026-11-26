# Fluorite

> 형광펜이 태어난 광물 **형석(Fluorite)** 의 이름을 딴, Obsidian 감성의 마크다운 노트 앱 (Windows 데스크톱 앱)

형석은 자외선을 받으면 스스로 빛을 냅니다. 이 현상에 붙은 이름이 **형광**(fluorescence)이고,
우리가 쓰는 **형광펜**도 여기서 나왔습니다. 그래서 Fluorite에서는 `==형광펜==`이 기본 문법입니다.

- **디자인**: Obsidian 기본 테마(다크·라이트)의 색·글자 크기·간격 체계를 그대로 따르고, 강조색만 **형석 그린**으로 바꿨습니다.
- **아이콘**: 형석이 쪼개질 때 생기는 정팔면체 결정 (독자 디자인, `build/icon.svg`).

## 설치 (Windows)

### 설치 파일 받기

GitHub 저장소의 **Actions → Fluorite Windows 빌드** → 최근 실행 → **Artifacts** 의 `Fluorite-Windows` 를 내려받아 압축을 풉니다.

- `Fluorite-Setup-<버전>.exe` — 설치 프로그램 (시작 메뉴·바탕 화면 바로 가기 생성)
- `Fluorite-<버전>-portable.exe` — 설치 없이 바로 실행

코드 서명이 없어서 처음 실행할 때 Windows SmartScreen이 경고를 띄울 수 있습니다. **추가 정보 → 실행**을 누르면 됩니다.

### 직접 빌드

[Node.js](https://nodejs.org) 22 이상이 필요합니다.

```bat
cd fluorite
npm install
npm start          :: 개발 모드로 실행
npm run dist       :: release\ 에 설치 파일 생성
```

## 보관함

- 처음 실행하면 `문서\Fluorite` 폴더를 보관함으로 만들고 안내 노트를 넣습니다.
- 노트는 평범한 `.md` 파일이라 메모장·VS Code 등 다른 프로그램으로 열어도 됩니다. 다른 프로그램에서 고치면 Fluorite 창으로 돌아올 때 반영됩니다.
- 왼쪽 아래 보관함 이름 → **다른 폴더를 보관함으로 열기**로 아무 폴더나 열 수 있습니다. Obsidian 보관함 폴더도 그대로 열립니다.
- 노트를 지우면 Windows 휴지통으로 갑니다.

## Obsidian에서 가져온 것

| 기능 | 사용법 |
|---|---|
| 명령 팔레트 | `Ctrl+P` — 퍼지 검색, **한글 초성 검색**(`ㅎㄱㅍ` → 형광펜), 최근 사용 명령이 위로 |
| 빠른 전환기 | `Ctrl+O` — 노트 이름으로 이동, 없으면 `Shift+Enter`로 새로 만들기 |
| 형광펜 | `==글자==`, `Ctrl+Shift+H` |
| 내부 링크 | `[[노트]]`, `[[노트\|별칭]]`, `[[노트#제목]]` — 없는 노트는 흐리게 표시, 누르면 생성 |
| 백링크·개요 | 오른쪽 사이드바 |
| 할 일 목록 | `- [ ]` / `- [x]`, `Ctrl+Enter`로 전환, 읽기 보기에서 클릭 |
| 취소선 | `~~글자~~` |
| 보기 방식 | 편집 / 분할 / 읽기, `Ctrl+E`로 편집↔읽기 |
| 이름 바꾸기 | 제목을 바로 고치거나 `F2` — 다른 노트의 `[[링크]]`도 자동으로 고칩니다 |
| 오늘의 노트 | 리본의 달력 아이콘 (`YYYY-MM-DD`) |

## Fluorite만의 문법

### 1. 밑줄 `++글자++` (`Ctrl+U`)

한글 문서·과제에서는 굵게보다 밑줄을 더 자주 씁니다.

### 2. 읽기 표기 `{바탕|읽기}` (`Alt+R`)

한자·외국어 위에 작은 글씨로 읽는 법을 붙입니다(HTML `<ruby>`).

```markdown
{螢石|형석}        → 螢石 위에 “형석”
{螢石|형|석}       → 글자마다 하나씩
```

### 3. 유니코드 코드 표기 `U+XXXX`

코드 번호로 글자를 넣습니다.

```markdown
U+1F48E                 → 💎
U+2192 U+221E U+2103    → → ∞ ℃
\u{1F469 200D 1F52C}    → 👩‍🔬  (여러 코드를 이어 붙인 한 글자)
\U+1F48E                → U+1F48E  (표기 그대로)
```

`` `코드` `` 안, 링크 주소, HTML 태그 안의 표기는 바꾸지 않습니다.

### 한국어 조사 배려

CommonMark의 강조 규칙에서는 `**형광(螢光)**이고`처럼 문장부호 바로 뒤에 조사가 붙으면 강조가 닫히지 않습니다.
Fluorite의 확장 기호(`==`, `++`)는 “기호 안쪽이 공백이 아니면 열고 닫는다”는 규칙을 써서
`==형광(螢光)==이고`가 의도대로 표시됩니다. CommonMark 문법(`*`, `**`)은 표준 그대로 둡니다.

## HTML

CommonMark 규칙대로 HTML 태그(`<details>`, `<span style="…">`, `<kbd>`, `<sub>` 등)와
문자 참조(`&copy;`, `&#128142;`)를 그대로 쓸 수 있습니다. 편집기에서는 태그 이름·속성·값·문자 참조를 색으로 구분합니다.
보안을 위해 `<script>`, `<iframe>`, `on…=` 속성, `javascript:` 링크는 표시하지 않습니다.

## CommonMark 지원

파서는 [markdown-it](https://github.com/markdown-it/markdown-it) 14의 CommonMark 모드이며,
CommonMark 0.31.2 명세 예제 **652개 전부**로 검사합니다.

```
npm test
```

```
[순수 CommonMark] 652/652 통과
[확장 켬]        651/652 동일, 다른 예제 1개 (모두 확장 기호 포함: 예)
  · #590 Images: "![[foo]]\n\n[[foo]]: /url \"title\"\n"
[Fluorite 문법]      38개 테스트 통과
```

확장을 켰을 때 달라지는 예제는 1개뿐입니다. `[[foo]]: /url`이라는 (CommonMark상 잘못된) 참조 정의 줄을
위키링크로 읽기 때문이며, Obsidian도 같은 방식입니다.

그 밖의 테스트 (Playwright 필요: `npm i -D playwright`):

```
npm run test:app    :: 데스크톱 앱 – 보관함 생성, 저장, 이름 바꾸기, 바깥 변경 반영, 재실행
npm run test:e2e    :: 화면 – 편집·목록 이어쓰기·단축키·체크박스·링크 등 15개 항목
```

## 단축키

| 동작 | 단축키 |
|---|---|
| 명령 팔레트 / 빠른 전환기 | `Ctrl+P` / `Ctrl+O` |
| 새 노트 | `Ctrl+N` |
| 편집↔읽기 | `Ctrl+E` |
| 굵게 / 기울임 / 밑줄 | `Ctrl+B` / `Ctrl+I` / `Ctrl+U` |
| 형광펜 / 취소선 / 인라인 코드 | `Ctrl+Shift+H` / `Ctrl+Shift+X` / ``Ctrl+` `` |
| 읽기 표기 / 링크 | `Alt+R` / `Ctrl+K` |
| 할 일 전환 | `Ctrl+Enter` |
| 뒤로 / 앞으로 | `Alt+←` / `Alt+→` |
| 글자 크기 | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` |
| 이름 바꾸기 / 저장 | `F2` / `Ctrl+S` |
| 개발자 도구 | `Ctrl+Shift+I` |

목록·인용문에서 `Enter`를 누르면 기호가 이어지고, 빈 항목에서 `Enter`를 누르면 끝납니다. `Tab`/`Shift+Tab`은 들여쓰기입니다.
한글 입력 조합 중에는 이 동작이 끼어들지 않습니다.

## 구성

```
fluorite/
├─ electron/main.js      데스크톱 앱 – 창, 보관함 파일 읽기·쓰기, 저장 대화상자
├─ electron/preload.js   화면에 여는 기능 (보관함 폴더 밖은 접근 불가)
├─ index.html            앱 화면
├─ css/fluorite.css      테마 (Obsidian 기본 테마 + 형석 그린)
├─ js/syntax.js          마크다운 파서 + Fluorite 확장 문법
├─ js/app.js             편집기·명령 팔레트·보관함·사이드바
├─ js/doc-style.js       읽기 보기·HTML 내보내기 공통 서식
├─ js/icons.js           선 아이콘
├─ js/welcome.js         처음 실행 시 안내 노트
├─ js/vendor/            markdown-it 14.3.3 (MIT)
├─ build/                앱 아이콘 (svg / png / ico)
├─ test/                 CommonMark 명세·문법·화면·앱 테스트
└─ tools/build-single.js 브라우저용 한 파일 빌드 (npm run build:html)
```

## 알려진 한계

- 편집기는 Obsidian의 라이브 프리뷰가 아니라 **원문 강조 + 분할 미리보기** 방식입니다. 원문 강조는 글자 폭이 바뀌지 않도록 색으로만 표시합니다.
- 탭(여러 노트 동시에 열기)은 아직 없습니다.
- 표(GFM tables)·각주·수식은 CommonMark 범위 밖이라 지원하지 않습니다.
