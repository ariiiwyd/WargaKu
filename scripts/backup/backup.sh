#!/usr/bin/env bash
# Membuat satu cadangan WargaKu terenkripsi: database (+ berkas Storage bila diminta).
#
#   bash scripts/backup/backup.sh <folder-keluar> [--files]
#
# Env wajib: SUPABASE_DB_URL (Session pooler, dengan kata sandi), BACKUP_PASSPHRASE.
# Untuk --files juga: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.
# Butuh Supabase CLI + Docker (pg_dump berjalan di kontainer). Dipakai oleh
# .github/workflows/backup.yml; log hanya berisi ukuran dan jumlah, bukan isi data.
set -euo pipefail
OUT=${1:?Pakai: backup.sh <folder-keluar> [--files]}
WITH_FILES=${2:-}
: "${SUPABASE_DB_URL:?Isi SUPABASE_DB_URL}" "${BACKUP_PASSPHRASE:?Isi BACKUP_PASSPHRASE}"
HERE=$(cd "$(dirname "$0")" && pwd)
SUPABASE=${SUPABASE_CLI:-supabase}

umask 077
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
STAMP=$(TZ=Asia/Jakarta date +%Y-%m-%d_%H%M)
NAME="wargaku-$STAMP"
mkdir -p "$WORK/$NAME" "$OUT"

echo "→ Mencadangkan database…"
"$SUPABASE" db dump --remote="$SUPABASE_DB_URL" --role-only -f "$WORK/$NAME/roles.sql" >/dev/null
"$SUPABASE" db dump --remote="$SUPABASE_DB_URL" -f "$WORK/$NAME/schema.sql" >/dev/null
# Daftar bucket dibuat ulang oleh migration saat pemulihan, jadi tidak ikut di data.
"$SUPABASE" db dump --remote="$SUPABASE_DB_URL" --data-only --use-copy -x storage.buckets -f "$WORK/$NAME/data.sql" >/dev/null
grep -q 'COPY "public"."neighborhoods"' "$WORK/$NAME/data.sql" || { echo "✗ Data RT tidak ada di cadangan, periksa SUPABASE_DB_URL" >&2; exit 1; }
grep -q 'COPY "auth"."users"' "$WORK/$NAME/data.sql" || { echo "✗ Data akun tidak ada di cadangan" >&2; exit 1; }
echo "  database: $(du -h "$WORK/$NAME/data.sql" | cut -f1) data, $(grep -c '^COPY ' "$WORK/$NAME/data.sql") tabel"

if [ "$WITH_FILES" = "--files" ]; then
  echo "→ Mencadangkan berkas Storage…"
  node "$HERE/storage.mjs" download "$WORK/$NAME/storage"
  NAME_OUT="$NAME-lengkap"
else
  NAME_OUT="$NAME-database"
fi

cat > "$WORK/$NAME/INFO.txt" <<INFO
Cadangan WargaKu $STAMP WIB ($([ "$WITH_FILES" = "--files" ] && echo "database + berkas" || echo "database saja"))
Commit migration: ${GITHUB_SHA:-$(git -C "$HERE" rev-parse HEAD 2>/dev/null || echo tidak-diketahui)}
Pulihkan dengan .github/workflows/restore.yml atau scripts/backup/restore.sh (lihat README).
INFO

tar -C "$WORK" -czf "$WORK/$NAME_OUT.tar.gz" "$NAME"
node "$HERE/crypt.mjs" encrypt "$WORK/$NAME_OUT.tar.gz" "$OUT/$NAME_OUT.tar.gz.enc"
echo "✓ $NAME_OUT.tar.gz.enc ($(du -h "$OUT/$NAME_OUT.tar.gz.enc" | cut -f1))"
