#!/usr/bin/env bash
# 빌드한 파일을 GitHub Release(v버전)에 올린다. 저장소 맨 위에서 실행한다.
# Windows·Android 작업이 동시에 부르므로, Release 가 없으면 만들되
# 다른 작업이 먼저 만들어 실패하면(422) 그대로 올리기만 한다.
set -euo pipefail
V=$(node -p "require('./package.json').version")
for f in "$@"; do [ -f "$f" ] || { echo "::error::빠진 파일: $f"; exit 1; }; done
NOTES="Fluorite $V — Windows 설치판: Fluorite-Setup-$V.exe · 휴대용: Fluorite-$V-portable.exe · Android: Fluorite-$V.apk · 웹 앱(아이폰): Fluorite-$V-web.zip"
for i in 1 2 3 4 5; do
  if gh release view "v$V" >/dev/null 2>&1 || gh release create "v$V" --target "$GITHUB_SHA" --title "$V" --notes "$NOTES"; then
    if gh release upload "v$V" "$@" --clobber; then echo "v$V 에 올림: $*"; exit 0; fi
  fi
  echo "다시 시도 ($i)…"; sleep $((i * 5))
done
echo "::error::Release v$V 에 올리지 못함"; exit 1
