#!/usr/bin/env bash
# Memulihkan cadangan WargaKu ke project Supabase BARU yang masih kosong.
#
#   bash scripts/backup/restore.sh <cadangan.tar.gz.enc> [cadangan-lengkap.tar.gz.enc]
#
# Argumen pertama: cadangan terbaru (database). Bila itu cadangan harian "-database",
# berikan cadangan "-lengkap" terbaru sebagai argumen kedua untuk berkas Storage.
#
# Env wajib: TARGET_DB_URL (Session pooler project tujuan), BACKUP_PASSPHRASE.
# Untuk cadangan "-lengkap" juga: TARGET_SUPABASE_URL, TARGET_SERVICE_ROLE_KEY.
# Butuh: Node, psql, Supabase CLI. Dipakai oleh .github/workflows/restore.yml.
#
# Urutan: struktur database dari migration (db push) → data (pemicu dimatikan
# selama impor) → berkas Storage → pemilik berkas. Menolak jalan bila project
# tujuan sudah berisi data RT, supaya production tidak tertimpa.
set -euo pipefail
ENC=${1:?Pakai: restore.sh <cadangan.tar.gz.enc> [cadangan-lengkap.tar.gz.enc]}
FILES_ENC=${2:-}
: "${TARGET_DB_URL:?Isi TARGET_DB_URL}" "${BACKUP_PASSPHRASE:?Isi BACKUP_PASSPHRASE}"
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)
SUPABASE=${SUPABASE_CLI:-supabase}

umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

open_backup() { # <berkas.enc> <folder>
  mkdir -p "$2"
  node "$HERE/crypt.mjs" decrypt "$1" "$2.tar.gz" || return 1
  tar -C "$2" -xzf "$2.tar.gz" || return 1
  rm -f "$2.tar.gz"
  find "$2" -mindepth 1 -maxdepth 1 -type d -name 'wargaku-*' | head -n1
}

echo "→ Membuka cadangan…"
DIR=$(open_backup "$ENC" "$WORK/db") || exit 1
[ -f "$DIR/data.sql" ] || { echo "✗ data.sql tidak ada di cadangan" >&2; exit 1; }
head -n1 "$DIR/INFO.txt"
STORAGE_DIR="$DIR/storage"
if [ -n "$FILES_ENC" ]; then
  FDIR=$(open_backup "$FILES_ENC" "$WORK/files") || exit 1
  [ -d "$FDIR/storage" ] || { echo "✗ Cadangan kedua tidak berisi berkas Storage (pakai yang '-lengkap')" >&2; exit 1; }
  head -n1 "$FDIR/INFO.txt"
  STORAGE_DIR="$FDIR/storage"
fi

psql_target() { psql "$TARGET_DB_URL" --no-psqlrc --quiet -v ON_ERROR_STOP=1 "$@"; }

HAS_DATA=$(psql_target -tAc "select case when to_regclass('public.neighborhoods') is null then 0 else (select count(*) from public.neighborhoods) end")
if [ "$HAS_DATA" != "0" ]; then
  echo "✗ Project tujuan sudah berisi data RT. Pemulihan hanya ke project baru yang kosong." >&2
  exit 1
fi

echo "→ Membuat struktur database dari migration…"
(cd "$ROOT" && "$SUPABASE" db push --remote="$TARGET_DB_URL" --include-all --yes >/dev/null)

echo "→ Mengimpor data…"
psql_target --single-transaction -f "$DIR/data.sql" >/dev/null
echo "  $(psql_target -tAc "select count(*) from public.residents") warga, $(psql_target -tAc "select count(*) from auth.users") akun"

if [ -d "$STORAGE_DIR" ]; then
  : "${TARGET_SUPABASE_URL:?Isi TARGET_SUPABASE_URL}" "${TARGET_SERVICE_ROLE_KEY:?Isi TARGET_SERVICE_ROLE_KEY}"
  echo "→ Mengunggah berkas Storage…"
  SUPABASE_URL=$TARGET_SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY=$TARGET_SERVICE_ROLE_KEY \
    node "$HERE/storage.mjs" upload "$STORAGE_DIR" --overwrite
  node "$HERE/owners.mjs" "$DIR/data.sql" > "$WORK/owners.sql"
  psql_target -f "$WORK/owners.sql" >/dev/null
else
  echo "  (tanpa berkas Storage: berikan cadangan '-lengkap' sebagai argumen kedua)"
fi

echo "✓ Pemulihan selesai. Lanjutkan langkah setelah pemulihan di README."
