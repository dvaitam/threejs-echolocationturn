#!/usr/bin/env bash
set -euo pipefail
DESC="$1"
OUT="$2"
LOG="${3:-/tmp/agy_echo_$(basename "$OUT" .png).log}"
mkdir -p "$(dirname "$OUT")"
DIR="$(dirname "$OUT")"
ABS_DIR="$(cd "$DIR" && pwd)"
ABS_OUT="$ABS_DIR/$(basename "$OUT")"
ROOT="/home/ubuntu/threejs_echolocationturn"

PROMPT="generate image: ${DESC}

Save the generated image as a PNG at exactly this absolute path:
${ABS_OUT}

Requirements:
- Create parent directories if needed.
- Overwrite if the file already exists.
- Do not write unrelated files.
- After the file is on disk, print a single line: SAVED: ${ABS_OUT}"

echo "=== agy start $(date -u +%H:%M:%S) -> $ABS_OUT" | tee "$LOG"
set +e
/home/ubuntu/.local/bin/agy --dangerously-skip-permissions \
  --add-dir "$ABS_DIR" \
  --add-dir "$ROOT" \
  --print-timeout 8m \
  -p "$PROMPT" >>"$LOG" 2>&1
RC=$?
set -e
echo "agy_rc=$RC" >>"$LOG"

if [[ -s "$ABS_OUT" ]]; then
  echo "OK $ABS_OUT $(wc -c < "$ABS_OUT") bytes"
  exit 0
fi

FOUND="$(find "$ABS_DIR" "$ROOT" /tmp /home/ubuntu -maxdepth 6 -type f \( -iname '*.png' -o -iname '*.jpg' -o -iname '*.webp' \) -mmin -15 -printf '%T@ %p\n' 2>/dev/null | sort -nr | head -n 40)"
echo "candidates:" >>"$LOG"
echo "$FOUND" >>"$LOG"
# pick newest that is not design_ref
while IFS= read -r line; do
  NEWEST="$(echo "$line" | cut -d' ' -f2-)"
  case "$NEWEST" in
    *design_ref.png) continue ;;
  esac
  if [[ -n "${NEWEST:-}" && -s "$NEWEST" && "$NEWEST" != "$ABS_OUT" ]]; then
    cp -f "$NEWEST" "$ABS_OUT"
    echo "RELOCATED $NEWEST -> $ABS_OUT"
    exit 0
  fi
done <<< "$FOUND"
echo "FAIL $ABS_OUT"
exit 1
