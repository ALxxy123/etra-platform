#!/usr/bin/env bash
#
# استعادة نسخة احتياطية مشفّرة.
#
#   ./scripts/restore-db.sh backups/etra-20260803-101500.dump.gpg
#
#   RESTORE_DATABASE_URL           قاعدة الوجهة (إلزامي)
#   BACKUP_ENCRYPTION_PASSPHRASE   عبارة فك التشفير (إلزامية)
#   RESTORE_CONFIRM=yes            تأكيد صريح — بدونه لا يُنفَّذ شيء
#
# ⚠️ الاستعادة تكتب فوق بيانات الوجهة. التأكيد الصريح مقصود: نسخة احتياطية
# استُعيدت على القاعدة الخطأ تُحوّل حادثة إلى كارثة.

set -euo pipefail
umask 077

archive="${1:?مرّر مسار ملف النسخة المشفّرة}"
: "${RESTORE_DATABASE_URL:?RESTORE_DATABASE_URL غير مضبوط}"
: "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE غير مضبوط}"

if [ "${RESTORE_CONFIRM:-}" != "yes" ]; then
  echo "✖ الاستعادة ستكتب فوق بيانات قاعدة الوجهة." >&2
  echo "  راجع RESTORE_DATABASE_URL ثم أعد التشغيل بـ RESTORE_CONFIRM=yes" >&2
  exit 1
fi

workdir="$(mktemp -d)"
trap 'rm -rf -- "$workdir"' EXIT
dump="${workdir}/restore.dump"

echo "▶ فكّ التشفير…"
printf '%s' "$BACKUP_ENCRYPTION_PASSPHRASE" |
  gpg --batch --yes --quiet --pinentry-mode loopback --decrypt --passphrase-fd 0 \
    --output "$dump" "$archive"

listing="$(pg_restore --list "$dump")"
tables="$(printf '%s\n' "$listing" | awk '/TABLE DATA/ { count++ } END { print count+0 }')"
if [ "$tables" -eq 0 ]; then
  echo '✖ النسخة لا تحوي بيانات جداول — أُلغيت الاستعادة.' >&2
  exit 1
fi
echo "▶ النسخة تحوي ${tables} جدولاً — البدء…"

# --clean --if-exists: يحذف الكائن قبل إعادة إنشائه، فالاستعادة فوق قاعدة
# مأهولة لا تفشل بـ«already exists».
pg_restore \
  --dbname="$RESTORE_DATABASE_URL" \
  --clean --if-exists \
  --exit-on-error \
  --no-owner --no-privileges \
  "$dump"

echo "✔ تمّت الاستعادة."
