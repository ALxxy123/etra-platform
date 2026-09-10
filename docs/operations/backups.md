# النسخ الاحتياطي والاستعادة

نسخة يومية مشفّرة من قاعدة الإنتاج، تأخذها [`.github/workflows/backup.yml`](../../.github/workflows/backup.yml)
في ٠٢:٠٠ ت.ع (٠٥:٠٠ بتوقيت الرياض) بلا أي تدخّل.

## ما يجب ضبطه مرّة واحدة

في `Settings → Secrets and variables → Actions` بالمستودع:

| السرّ | القيمة |
| --- | --- |
| `BACKUP_DATABASE_URL` | رابط قاعدة الإنتاج كاملاً **بـ`sslmode=require`** |
| `BACKUP_ENCRYPTION_PASSPHRASE` | عبارة تشفير طويلة عشوائية |

اختيارية — نسخة خارج GitHub على Cloudflare R2:
`R2_ACCESS_KEY_ID` · `R2_SECRET_ACCESS_KEY` · `R2_BACKUP_BUCKET` · و`R2_ENDPOINT` (أو `R2_ACCOUNT_ID`).

| الحالة | ما يحدث |
| --- | --- |
| كلّها غائبة | الخطوة تُتخطّى **بتنبيه ظاهر** («لا نسخة خارجية»)، والملخّص يقول إن النسخة في GitHub وحده. |
| بعضها مضبوط وبعضها ناقص | **تفشل الوظيفة** برسالة تسمّي المتغيّر الناقص — ضبطٌ جزئي خطأ لا يُسكت عنه. |
| كلّها مضبوطة | تُنسخ إلى `s3://<bucket>/db/…`، والملخّص يؤكّد ذلك. |

### إن غابت أسرار النسخ نفسها

`BACKUP_DATABASE_URL` أو `BACKUP_ENCRYPTION_PASSPHRASE` غائب ⇒ **لا نسخة**. الوظيفة
تبقى خضراء (كي لا يحمرّ CI قبل ضبط الأسرار أول مرة) لكنها **لا تمرّ صامتة**:
تنبيه `::warning::` بعنوان «لم تُؤخذ نسخة احتياطية» يظهر في قائمة Actions وصفحة
التشغيل، والملخّص يسمّي الأسرار الناقصة. **الوظيفة الخضراء مع هذا التنبيه تعني
أنه لا نسخة** — لا تُقرأ نجاحاً.

### ⚠️ فخّان يخصّان إنتاج إترا

1. **اسم القاعدة يبدأ بمسافة** (`" etra-db-secure"`) — تُكتب `%20` داخل الرابط:
   `postgresql://USER:PASS@HOST:PORT/%20etra-db-secure?sslmode=require`
2. **`sslmode=no-verify` لا يعمل هنا.** يعرفه عميل `pg` في التطبيق، ولا يعرفه
   `pg_dump`. رابط النسخ الاحتياطي وحده يستخدم `require`.

> 🔐 **احفظ عبارة التشفير خارج GitHub.** بدونها النسخ كلها كتل بايتات
> عديمة الفائدة — وهذا بالضبط ما يجعلها آمنة.

## أين تُحفظ النسخة

- **أثر GitHub** مشفّر بـAES256، يُستبقى ٣٠ يوماً.
- **R2** (إن ضُبط) نسخة خارجية دائمة. نسخة احتياطية تعيش في المكان نفسه الذي
  قد يُفقد الوصول إليه ليست نسخة احتياطية.

## الحارس الذي يمنع «النسخة الفارغة»

النسخة الناجحة لمخطّط فارغ أخطر من فشل صريح: تبدو سليمة حتى لحظة الاستعادة.
لذلك يعدّ السكربت كتل بيانات الجداول ويفشل تحت ٢٠ جدولاً
(`BACKUP_MIN_TABLES` يغيّر الحدّ).

**ما يصلك بريداً وما لا يصل:** فشل الـworkflow (نسخة فارغة، `pg_dump` تعذّر، R2
مضبوط جزئياً) يصلك بريداً من GitHub. أمّا **التخطّي لغياب الأسرار فلا يُرسل
بريداً** — لأن الوظيفة خضراء — ويظهر تنبيهاً في صفحة Actions وحدها. راجعها بعد
أي تغيير في الأسرار.

## نسخة يدوية الآن

من تبويب Actions ← `Database backup` ← `Run workflow`. أو محلياً:

```bash
export BACKUP_DATABASE_URL='postgresql://…?sslmode=require'
export BACKUP_ENCRYPTION_PASSPHRASE='…'
./scripts/backup-db.sh          # المخرج في ./backups
```

## الاستعادة

```bash
export RESTORE_DATABASE_URL='postgresql://…?sslmode=require'
export BACKUP_ENCRYPTION_PASSPHRASE='…'
RESTORE_CONFIRM=yes ./scripts/restore-db.sh backups/etra-20260803-020000.dump.gpg
```

`RESTORE_CONFIRM=yes` إلزامي عمداً: نسخة استُعيدت على القاعدة الخطأ تحوّل
حادثة إلى كارثة.

لاستعادة جدول واحد فقط بدل القاعدة كلها — الصيغة `custom` تسمح بذلك:

```bash
gpg --decrypt --output restore.dump backups/etra-….dump.gpg
pg_restore --dbname="$RESTORE_DATABASE_URL" --data-only --table=payments restore.dump
```

## تمرين الاستعادة

نسخة لم تُختبر استعادتها ليست نسخة احتياطية بل أمنية. **مرّة كل ربع سنة**:
نزّل آخر أثر، استعِده على قاعدة رميّة، وتحقّق من عدد المستخدمين والمدفوعات.

## متطلّبات التشغيل المحلي

`pg_dump` و`pg_restore` **من الإصدار ١٨ أو أحدث** (العميل الأقدم من الخادم
يرفض العمل)، و`gpg`. على ويندوز: `C:\Program Files\PostgreSQL\18\bin`،
وgpg يأتي مع Git for Windows.
