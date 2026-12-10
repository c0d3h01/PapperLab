#!/usr/bin/env bash
# Side-by-side videos of two layout-shift runs: the first label on the left,
# the second on the right, one MP4 per page and width that both runs recorded.
#
#   tests/layout-shift/compare.sh before after [name-filter]
#
# Output: out/layout-shift/compare/<page>-<width>.mp4. Needs ffmpeg on PATH.
set -euo pipefail
cd "$(dirname "$0")/../.."
a=${1:?first label}; b=${2:?second label}; filter=${3:-}
src=out/layout-shift; dest=$src/compare
mkdir -p "$dest"
for left in "$src/$a"/*.webm; do
  name=$(basename "$left" .webm)
  [[ -n $filter && $name != *"$filter"* ]] && continue
  right="$src/$b/$name.webm"
  [[ -f $right ]] || continue
  ffmpeg -loglevel error -y -i "$left" -i "$right" \
    -filter_complex "[0:v]pad=iw+24:ih:0:0:white[l];[l][1:v]hstack=inputs=2:shortest=0,pad=ceil(iw/2)*2:ceil(ih/2)*2" \
    -c:v libx264 -crf 18 -pix_fmt yuv420p -movflags +faststart "$dest/$name.mp4"
  echo "$dest/$name.mp4"
done
