#!/usr/bin/env bash
# Mengisi secret GitHub untuk cadangan otomatis WargaKu. Jalankan sendiri dari folder proyek:
#   bash scripts/backup/setup-backup.sh            secret cadangan (project production)
#   bash scripts/backup/setup-backup.sh --restore  secret project tujuan pemulihan
# Butuh gh (sudah login). Nilai yang diketik tidak ditampilkan, tidak disimpan di disk,
# dan dikirim ke gh lewat stdin (bukan argumen perintah).
set -euo pipefail
cd "$(dirname "$0")/../.."
command -v gh >/dev/null || { echo "Pasang GitHub CLI (gh) lalu gh auth login" >&2; exit 1; }
REPO=$(gh repo view --json nameWithOwner -q .nameWithOwner)

ask_secret() { # <label> → nilai di $REPLY
  read -r -s -p "$1: " REPLY; echo
  [ -n "$REPLY" ] || { echo "Tidak boleh kosong" >&2; exit 1; }
}
check_db_url() {
  case "$1" in
    postgresql://*pooler.supabase.com:5432/*) ;;
    *) echo "Pakai connection string 'Session pooler' (…pooler.supabase.com:5432…), lengkap dengan kata sandi." >&2; exit 1 ;;
  esac
}

if [ "${1:-}" = "--restore" ]; then
  echo "Project TUJUAN pemulihan (project baru, bukan production) di $REPO"
  read -r -p "Project URL tujuan (https://<ref>.supabase.co): " URL
  [[ "$URL" =~ ^https://[a-z0-9]+\.supabase\.co/?$ ]] || { echo "Format URL tidak valid" >&2; exit 1; }
  ask_secret "Connection string Session pooler tujuan"; check_db_url "$REPLY"
  printf '%s' "$REPLY" | gh secret set RESTORE_DB_URL --repo "$REPO"
  ask_secret "service_role key tujuan"
  printf '%s' "$REPLY" | gh secret set RESTORE_SERVICE_ROLE_KEY --repo "$REPO"
  printf '%s' "${URL%/}" | gh secret set RESTORE_SUPABASE_URL --repo "$REPO"
  echo "✓ Secret tujuan tersimpan. Jalankan workflow 'Pulihkan cadangan' di tab Actions."
  exit 0
fi

REF=$(cat supabase/.temp/project-ref 2>/dev/null || true)
[ -n "$REF" ] || { echo "Project belum di-link. Jalankan dulu: npx supabase link" >&2; exit 1; }
echo "Cadangan project $REF → artifact terenkripsi di $REPO"
echo "Ambil dari Supabase Dashboard → Connect → Session pooler, dan Project Settings → API Keys."
ask_secret "Connection string Session pooler (dengan kata sandi database)"; check_db_url "$REPLY"
printf '%s' "$REPLY" | gh secret set SUPABASE_DB_URL --repo "$REPO"
ask_secret "service_role key"
printf '%s' "$REPLY" | gh secret set SUPABASE_SERVICE_ROLE_KEY --repo "$REPO"
printf '%s' "https://$REF.supabase.co" | gh secret set SUPABASE_URL --repo "$REPO"

if gh secret list --repo "$REPO" | grep -q '^BACKUP_PASSPHRASE'; then
  echo "BACKUP_PASSPHRASE sudah ada, tidak diubah (cadangan lama tetap bisa dibuka)."
else
  PASS=$(openssl rand -base64 33 | tr -d '\n')
  printf '%s' "$PASS" | gh secret set BACKUP_PASSPHRASE --repo "$REPO"
  cat <<MSG

==================== SIMPAN SEKARANG ====================
Kata sandi cadangan (hanya ditampilkan sekali):

  $PASS

Simpan di pengelola kata sandi / catatan aman milik Ketua RT.
Tanpa kata sandi ini, cadangan TIDAK BISA dibuka. Jangan
dikirim lewat chat atau disimpan di repo.
=========================================================
MSG
  read -r -p "Tekan Enter setelah tersimpan… " _
  clear 2>/dev/null || true
fi
echo "✓ Secret cadangan tersimpan. Coba jalankan: gh workflow run backup.yml"
