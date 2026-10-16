/**
 * تمهيد قاعدة البيانات — يعمل مرة عند كل إقلاع، قبل تشغيل التطبيق، وبصلاحيات
 * المالك (MIGRATE_DATABASE_URL). كل خطوة فيه idempotent فلا ضرر من تكرارها.
 *
 * لماذا هنا لا في هجرة Prisma: الأدوار والصلاحيات وإعدادات القاعدة ليست جزءاً
 * من المخطط، وPrisma لا يديرها. ولأن القاعدة الجديدة على شبكة CranL الداخلية
 * فلا يمكن الوصول إليها إلا من داخل الحاوية.
 *
 *   1) إنشاء/تحديث دور التطبيق المقيّد (لا DDL، لا superuser)
 *   2) إعدادات حماية ومراقبة على مستوى القاعدة
 *   3) نقل بيانات لمرة واحدة من القاعدة القديمة (إن وُجد LEGACY_DATABASE_URL)
 */
import { Client } from 'pg';

// متغيّر بقيمة فارغة = معطّل. لوحات النشر لا تحذف متغيّراً، بل تُفرّغه، فلا
// يصحّ استعمال ?? هنا (يمرّر "" كقيمة صالحة).
const OWNER_URL =
  process.env.MIGRATE_DATABASE_URL?.trim() || process.env.DATABASE_URL?.trim();
const LEGACY_URL = process.env.LEGACY_DATABASE_URL?.trim();
const APP_USER = process.env.APP_DB_USER?.trim() || 'etra_app';
const APP_PASSWORD = process.env.APP_DB_PASSWORD?.trim();

/** جداول لا تُنقل: تاريخ الهجرات يخصّ كل قاعدة على حدة */
const SKIP_TABLES = new Set(['_prisma_migrations']);

function log(msg: string): void {
  console.log(`[bootstrap-db] ${msg}`);
}

/** يقتبس معرّفاً (اسم جدول/عمود) بأمان */
function ident(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/**
 * دور التطبيق: قراءة وكتابة على بيانات schema العام فقط. لا CREATE، لا DROP،
 * لا صلاحيات على أدوار أو قواعد أخرى. أي اختراق للتطبيق يبقى محصوراً في البيانات.
 */
async function ensureAppRole(owner: Client): Promise<void> {
  if (!APP_PASSWORD) {
    log('APP_DB_PASSWORD غير مضبوط — تخطّي إنشاء دور التطبيق');
    return;
  }

  const { rows } = await owner.query(
    'select 1 from pg_roles where rolname = $1',
    [APP_USER],
  );
  const verb = rows.length === 0 ? 'create' : 'alter';

  // CREATE/ALTER ROLE أمر إداري لا يقبل معاملات ($1)، وبناء الجملة بلصق كلمة
  // المرور نصاً يفتح باب الحقن. نمرّرها عبر set_config (يقبل معاملات) ثم نقتبسها
  // داخل الخادم بـformat('%L') الذي يهرّب المحتوى بأمان. الوسيط الثالث في
  // set_config محلي للمعاملة، فلا بد من معاملة صريحة تضمّ الضبط والتنفيذ معاً
  // (وتضمن ألا تبقى كلمة المرور في إعدادات الجلسة بعدها).
  await owner.query('begin');
  try {
    await owner.query(`select set_config('bootstrap.pw', $1, true)`, [APP_PASSWORD]);
    await owner.query(`select set_config('bootstrap.role', $1, true)`, [APP_USER]);
    await owner.query(`do $$
      begin
        execute format(
          '${verb} role %I with login password %L nosuperuser nocreatedb nocreaterole',
          current_setting('bootstrap.role'),
          current_setting('bootstrap.pw')
        );
      end $$;`);
    await owner.query('commit');
  } catch (e) {
    await owner.query('rollback').catch(() => undefined);
    throw e;
  }
  log(rows.length === 0 ? `أُنشئ الدور ${APP_USER}` : `حُدّثت كلمة مرور الدور ${APP_USER}`);

  const db = (await owner.query('select current_database() as d')).rows[0].d;
  await owner.query(`grant connect on database ${ident(db)} to ${ident(APP_USER)}`);
  await owner.query(`grant usage on schema public to ${ident(APP_USER)}`);
  await owner.query(
    `grant select, insert, update, delete on all tables in schema public to ${ident(APP_USER)}`,
  );
  await owner.query(
    `grant usage, select on all sequences in schema public to ${ident(APP_USER)}`,
  );
  // الجداول التي تنشئها هجرات لاحقة ترث الصلاحيات تلقائياً
  await owner.query(
    `alter default privileges in schema public grant select, insert, update, delete on tables to ${ident(APP_USER)}`,
  );
  await owner.query(
    `alter default privileges in schema public grant usage, select on sequences to ${ident(APP_USER)}`,
  );
  // لا ينشئ جداول ولا يعدّل المخطط
  await owner.query(`revoke create on schema public from ${ident(APP_USER)}`);
  log(`ضُبطت صلاحيات ${APP_USER}: CRUD على public فقط، بلا DDL`);
}

/** إعدادات تُطبَّق على الاتصالات الجديدة — لا تحتاج إعادة تشغيل الخادم */
async function applyDatabaseSettings(owner: Client): Promise<void> {
  const db = (await owner.query('select current_database() as d')).rows[0].d;
  const settings: Array<[string, string]> = [
    // معاملة عالقة كانت تحتفظ بالأقفال إلى الأبد وتوقف autovacuum
    ['idle_in_transaction_session_timeout', '60s'],
    // سقف زمني لأي استعلام
    ['statement_timeout', '30s'],
    // تسجيل الاستعلامات البطيئة — لم يكن هناك أي رصد
    ['log_min_duration_statement', '500ms'],
    ['lock_timeout', '10s'],
  ];
  for (const [key, value] of settings) {
    await owner.query(`alter database ${ident(db)} set ${key} = '${value}'`);
  }
  log(`طُبّقت إعدادات القاعدة: ${settings.map(([k]) => k).join('، ')}`);

  try {
    await owner.query('create extension if not exists pg_stat_statements');
    log('pg_stat_statements مفعّل');
  } catch (e) {
    // يحتاج shared_preload_libraries وإعادة تشغيل الخادم — خارج سيطرتنا هنا
    log(`pg_stat_statements غير متاح (${(e as Error).message.split('\n')[0]})`);
  }
}

async function tablesInPublic(client: Client): Promise<string[]> {
  const { rows } = await client.query(
    `select c.relname as t
       from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r'
      order by c.relname`,
  );
  return rows.map((r: { t: string }) => r.t).filter((t) => !SKIP_TABLES.has(t));
}

/**
 * نقل لمرة واحدة. يتوقف فوراً إن كانت القاعدة الهدف غير فارغة، فلا يمكن أن
 * يدهس بيانات إنتاج قائمة حتى لو بقي المتغير مضبوطاً بالخطأ.
 */
async function importLegacyData(owner: Client): Promise<void> {
  if (!LEGACY_URL) return;

  const { rows: existing } = await owner.query('select count(*)::int c from users');
  if (existing[0].c > 0) {
    log('القاعدة الهدف تحتوي بيانات — تخطّي النقل');
    return;
  }

  const legacy = new Client({ connectionString: LEGACY_URL, statement_timeout: 60_000 });
  await legacy.connect();
  log('اتصال بالقاعدة القديمة للنقل');

  try {
    const targetTables = new Set(await tablesInPublic(owner));
    const sourceTables = (await tablesInPublic(legacy)).filter((t) =>
      targetTables.has(t),
    );

    // تعطيل فحص المفاتيح الأجنبية أثناء النقل ليصبح الترتيب غير مهم
    await owner.query(`set session_replication_role = 'replica'`);
    await owner.query('begin');

    let grandTotal = 0;
    for (const table of sourceTables) {
      const src = await legacy.query(`select * from ${ident(table)}`);
      if (src.rowCount === 0) continue;

      const cols = src.fields.map((f) => f.name);
      const colList = cols.map(ident).join(', ');

      // دفعات صغيرة حتى لا نتجاوز سقف 65535 معامل في البروتوكول
      const perBatch = Math.max(1, Math.floor(60000 / cols.length));
      for (let i = 0; i < src.rows.length; i += perBatch) {
        const batch = src.rows.slice(i, i + perBatch);
        const values: unknown[] = [];
        const tuples = batch.map((row, r) => {
          const ph = cols.map((c, ci) => {
            values.push((row as Record<string, unknown>)[c]);
            return `$${r * cols.length + ci + 1}`;
          });
          return `(${ph.join(', ')})`;
        });
        await owner.query(
          `insert into ${ident(table)} (${colList}) values ${tuples.join(', ')} on conflict do nothing`,
          values,
        );
      }
      grandTotal += src.rowCount ?? 0;
      log(`نُقل ${src.rowCount} سطر إلى ${table}`);
    }

    await owner.query('commit');
    await owner.query(`set session_replication_role = 'origin'`);
    await owner.query('analyze');
    log(`اكتمل النقل: ${grandTotal} سطر إجمالاً`);
  } catch (e) {
    await owner.query('rollback').catch(() => undefined);
    await owner.query(`set session_replication_role = 'origin'`).catch(() => undefined);
    throw e;
  } finally {
    await legacy.end();
  }
}

async function main(): Promise<void> {
  const { assertPreviewDatabaseIsolation } = await import('../scripts/check-startup-env.mjs');
  assertPreviewDatabaseIsolation(process.env);
  if (!OWNER_URL) {
    log('لا MIGRATE_DATABASE_URL ولا DATABASE_URL — تخطّي التمهيد');
    return;
  }
  const owner = new Client({ connectionString: OWNER_URL, statement_timeout: 120_000 });
  await owner.connect();
  try {
    await importLegacyData(owner);
    await applyDatabaseSettings(owner);
    await ensureAppRole(owner);
    log('اكتمل التمهيد');
  } finally {
    await owner.end();
  }
}

main().catch((e) => {
  // فشل التمهيد يعني أن التطبيق قد يقلع بصلاحيات أو بيانات ناقصة — نوقفه
  console.error('[bootstrap-db] فشل التمهيد:', e);
  process.exit(1);
});
