#!/usr/bin/env bash
#
# نسخة احتياطية مشفّرة من قاعدة إترا.
#
# يعمل محلياً وداخل GitHub Actions بالطريقة نفسها — لا منطق مزدوج يتباعد
# فرعاه مع الوقت.
#
#   BACKUP_DATABASE_URL            رابط الاتصال الكامل (إلزامي)
#   BACKUP_ENCRYPTION_PASSPHRASE   عبارة التشفير (إلزامية — النسخة تحوي بيانات
#                                  مستخدمين حقيقية فلا تُخزَّن أبداً بلا تشفير)
#   BACKUP_DIR                     مجلّد المخرجات (افتراضي: ./backups)
#   BACKUP_MIN_TABLES              أدنى عدد جداول مقبول (افتراضي: 20)
#
# ⚠️ ملاحظتان تخصّان إنتاج إترا تحديداً:
#   ١. اسم القاعدة يبدأ بمسافة، فتُكتب `%20` داخل الرابط.
#   ٢. `pg_dump` لا يعرف `sslmode=no-verify` (يعرفه عميل `pg` وحده) —
#      استخدم `sslmode=require` في رابط النسخ الاحتياطي.

set -euo pipefail
umask 077

: "${BACKUP_DATABASE_URL:?BACKUP_DATABASE_URL غير مضبوط}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE غير مضبوط}"

BACKUP_DIR="${BACKUP_DIR:-./backups}"
BACKUP_MIN_TABLES="${BACKUP_MIN_TABLES:-20}"
[[ "$BACKUP_MIN_TABLES" =~ ^[0-9]+$ ]] || { echo 'BACKUP_MIN_TABLES must be a non-negative integer' >&2; exit 1; }

stamp="$(date -u +%Y%m%d-%H%M%S)"
encrypted="${BACKUP_DIR}/etra-${stamp}.dump.gpg"

mkdir -p "$BACKUP_DIR"
workdir="$(mktemp -d "${BACKUP_DIR}/.etra-backup.XXXXXX")"
trap 'rm -rf -- "$workdir"' EXIT
dump="${workdir}/backup.dump"
pending="${workdir}/backup.dump.gpg"

echo "▶ أخذ النسخة…"
# -Fc (الصيغة المخصّصة): مضغوطة، وتسمح باستعادة انتقائية لجدول واحد.
# --no-owner --no-privileges: بدونهما تفشل الاستعادة على مثيل لا تُوجد فيه
# أدوار الإنتاج (dbetra / etra_app).
pg_dump "$BACKUP_DATABASE_URL" \
  --format=custom \
  --no-owner \
  --no-privileges \
  --file="$dump"

echo "▶ التحقق من محتوى النسخة…"
# نسخة «ناجحة» لمخطّط فارغ هي أخطر من فشل صريح: تبدو سليمة حتى لحظة
# الاستعادة. لذلك نعدّ كتل بيانات الجداول ونرفض ما دونها.
listing="$(pg_restore --list "$dump")"
tables="$(printf '%s\n' "$listing" | awk '/TABLE DATA/ { count++ } END { print count+0 }')"
if [ "$tables" -lt "$BACKUP_MIN_TABLES" ]; then
  echo "✖ النسخة تحوي ${tables} جدولاً فقط (الحدّ الأدنى ${BACKUP_MIN_TABLES})." >&2
  echo "  إمّا أن الرابط يشير لقاعدة خاطئة أو أن البيانات ضاعت — لا تُعتمد." >&2
  exit 1
fi

echo "▶ التشفير…"
printf '%s' "$BACKUP_ENCRYPTION_PASSPHRASE" |
  gpg --batch --yes --quiet \
    --pinentry-mode loopback \
    --symmetric --cipher-algo AES256 \
    --passphrase-fd 0 \
    --output "$pending" \
    "$dump"

# الملف الخام يحوي بيانات بلا تشفير — لا يبقى على القرص لحظة زائدة.
rm -f "$dump"
# Publish a complete ciphertext atomically, without replacing an existing backup
# when two runs share the same timestamp. Both files live on the same filesystem.
ln -- "$pending" "$encrypted"

size="$(du -h "$encrypted" | cut -f1)"
echo "✔ ${encrypted} (${tables} جدولاً، ${size})"

# تُقرأ في خطوات GitHub Actions التالية
if [ -n "${GITHUB_OUTPUT:-}" ]; then
  {
    echo "file=${encrypted}"
    echo "tables=${tables}"
    echo "stamp=${stamp}"
  } >>"$GITHUB_OUTPUT"
fi
