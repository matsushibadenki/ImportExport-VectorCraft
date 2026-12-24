#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
archive='@ZXP@'
echo "@HASH@  $archive" | /usr/bin/shasum -a 256 -c -
root="$HOME/Library/Application Support/Adobe/CEP/extensions"
dest="$root/io.vectorcraft.bridge.illustrator"
mkdir -p "$root"
if [[ -e "$dest" ]]; then
    echo "Already installed / インストール済み / 已安装"
    echo "$dest"
    exit 1
fi
tmp=$(mktemp -d "$root/.vectorcraft.XXXXXXXX")
trap 'if [[ -d "$tmp" ]]; then /bin/rm -rf "$tmp"; fi' EXIT
/usr/bin/unzip -q "$archive" -d "$tmp"
chmod 755 "$tmp/bin/vectorcraft-illustrator"
/usr/bin/codesign --verify "$tmp/bin/vectorcraft-illustrator"
photo="$tmp/photocraft/ImportExport-PhotoCraft.bundle"
if [[ -d "$photo" ]]; then
    chmod 755 "$photo/Contents/MacOS/ImportExport-PhotoCraft" "$photo/Contents/MacOS/pcraft-engine"
    /usr/bin/codesign --verify --deep "$photo"
fi
mv "$tmp" "$dest"
echo "Restart Illustrator / Illustratorを再起動してください / 请重新启动 Illustrator"
echo "Window → Extensions → ImportExport-VectorCraft"
