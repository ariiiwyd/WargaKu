#!/usr/bin/env bash
# Menyiapkan notifikasi push WargaKu di project Supabase yang sudah di-link
# (npx supabase link). Jalankan sekali dari folder proyek:  bash scripts/setup-push.sh
# - membuat kunci VAPID baru (tanpa mengunduh paket tambahan),
# - menyimpan kunci & rahasia webhook sebagai secret Edge Function,
# - men-deploy Edge Function send-push,
# - mencetak SQL untuk Vault yang perlu ditempel di SQL Editor Supabase.
# Menjalankan ulang membuat kunci baru: semua HP perlu mengaktifkan notifikasi lagi.
set -euo pipefail
cd "$(dirname "$0")/.."

REF=$(cat supabase/.temp/project-ref 2>/dev/null || true)
if [ -z "$REF" ]; then
  echo "Project belum di-link. Jalankan dulu: npx supabase link" >&2
  exit 1
fi

read -r -p "Email pengelola (dipakai layanan push bila ada masalah): " EMAIL
case "$EMAIL" in *@*.*) ;; *) echo "Format email tidak valid" >&2; exit 1 ;; esac

KEYS=$(node -e '
const c = require("crypto");
const { publicKey, privateKey } = c.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const pub = publicKey.export({ format: "jwk" });
const b = (s) => Buffer.from(s, "base64url");
console.log(Buffer.concat([Buffer.from([4]), b(pub.x), b(pub.y)]).toString("base64url"), privateKey.export({ format: "jwk" }).d);
')
PUB=${KEYS% *}
PRIV=${KEYS#* }
SECRET=$(openssl rand -hex 32)

echo "→ Menyimpan secret Edge Function…"
npx supabase secrets set --project-ref "$REF" \
  "VAPID_PUBLIC_KEY=$PUB" "VAPID_PRIVATE_KEY=$PRIV" "VAPID_SUBJECT=mailto:$EMAIL" "PUSH_WEBHOOK_SECRET=$SECRET"

echo "→ Men-deploy Edge Function send-push…"
npx supabase functions deploy send-push --no-verify-jwt --project-ref "$REF"

cat <<SQL

==================================================================
Langkah terakhir: buka Supabase → SQL Editor, tempel & jalankan SQL
berikut (sekali saja). Jangan bagikan isinya ke orang lain.
==================================================================
delete from vault.secrets where name in ('push_function_url', 'push_webhook_secret');
select vault.create_secret('https://$REF.supabase.co/functions/v1/send-push', 'push_function_url');
select vault.create_secret('$SECRET', 'push_webhook_secret');
==================================================================
SQL
