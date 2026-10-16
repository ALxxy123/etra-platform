#!/usr/bin/env node
/**
 * نشر إترا على CranL والتحقّق أن النشر وصل فعلاً.
 *
 *   CRANL_API_TOKEN   مفتاح CranL (إلزامي)
 *   CRANL_APP_ID      معرّف التطبيق (إلزامي)
 *   HEALTH_URL        مسار الصحّة العام (افتراضي: https://etra.sa/api/health)
 *   DEPLOY_TIMEOUT    ثوانٍ لانتظار البناء (افتراضي: 900)
 *   HEALTH_TIMEOUT    ثوانٍ لانتظار تحوّل الترافيك (افتراضي: 300)
 *   EXPECT_COMMIT     كوميت متوقّع للتحقق من هوية الكود
 *   EXPECT_VERSION    إصدار متوقّع جديد، بديل محدود عند غياب ختم الكوميت
 *   DRY_RUN=1         يقرأ الحالة ولا ينشر — للتحقق من الاتصال والصلاحيات
 *
 * ⚠️ الدرس الذي بُني عليه هذا السكربت: `status: "done"` من CranL يعني **انتهاء
 * البناء**، لا أن النطاق صار يخدم النسخة الجديدة. ولا انخفاض `uptime` يكفي:
 * في 2026-09-07 و2026-09-14 أُعيد إنشاء الحاوية (فانخفض `uptime`) بصورة
 * **البناء السابق**. الإثبات الوحيد أن الكوميت الذي يختمه البناء في
 * `/api/health` يساوي كوميت النشر الذي يعلنه CranL (`description: "Commit: …"`).
 * عند غياب الختم يلزم EXPECT_VERSION مختلف عن السابق ووقت بناء أحدث؛
 * هذا يثبت وصول الإصدار، ولا يثبت هوية الكوميت. uptime لا يكفي مطلقاً.
 *
 * بـNode لا بـbash+jq عمداً: يعمل كما هو على ويندوز عند المطوّر وعلى
 * ubuntu في GitHub Actions، بلا أداة إضافية تُثبَّت.
 */

import { sameCommit } from './verify-production.mjs';
import { pathToFileURL } from 'node:url';

const TOKEN = process.env.CRANL_API_TOKEN?.trim();
const APP_ID = process.env.CRANL_APP_ID?.trim();
const HEALTH_URL = process.env.HEALTH_URL?.trim() || 'https://etra.sa/api/health';
const MCP_URL = process.env.CRANL_MCP_URL?.trim() || 'https://app.cranl.com/api/mcp';
const DEPLOY_TIMEOUT = Number(process.env.DEPLOY_TIMEOUT ?? 900) * 1000;
const HEALTH_TIMEOUT = Number(process.env.HEALTH_TIMEOUT ?? 300) * 1000;
const DRY_RUN = process.env.DRY_RUN === '1';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function decodeToolResponse(raw) {
  const envelopes = raw.trim().startsWith('{')
    ? [JSON.parse(raw)]
    : raw.split(/\r?\n\r?\n/).flatMap((event) => {
      const data = event.split(/\r?\n/).filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trimStart()).join('\n');
      return data ? [JSON.parse(data)] : [];
    });
  const envelope = envelopes.findLast((entry) => entry.result !== undefined || entry.error);
  if (!envelope || envelope.error) throw new Error('CranL returned an invalid or failed RPC response.');
  const result = envelope.result;
  if (result?.isError) throw new Error('CranL tool failed; inspect the operation in the dashboard.');
  if (result?.structuredContent !== undefined) {
    if (result.structuredContent?.error || result.structuredContent?.success === false) throw new Error('CranL operation failed.');
    return result.structuredContent;
  }
  const content = result?.content?.filter((entry) => entry.type === 'text').map((entry) => entry.text).join('\n');
  if (!content) throw new Error('CranL returned no tool data.');
  let decoded;
  try { decoded = JSON.parse(content); } catch { throw new Error('CranL returned non-JSON tool data.'); }
  if (decoded?.error || decoded?.success === false) throw new Error('CranL operation failed.');
  return decoded;
}

export function deploymentStatus(status) {
  if (['done', 'success', 'succeeded'].includes(status)) return 'succeeded';
  if (['error', 'failed', 'cancelled', 'canceled'].includes(status)) return 'failed';
  return 'pending';
}

export function isNewDeployment(deployment, previousId, triggeredId) {
  if (!deployment?.id || deployment.id === previousId) return false;
  return !triggeredId || deployment.id === triggeredId;
}

export function trafficMatches(now, before, expectedCommit, expectedVersion) {
  if (now?.db !== 'up') return false;
  if (expectedCommit && now.commit) return sameCommit(now.commit, expectedCommit);
  // A version alone can already be running before deployment. Require a new,
  // valid build timestamp as well. Uptime never establishes code provenance.
  const builtAt = Date.parse(now.builtAt);
  const beforeBuiltAt = Date.parse(before?.builtAt);
  return Boolean(expectedVersion && expectedVersion !== before?.version && now.version === expectedVersion
    && Number.isFinite(builtAt) && Number.isFinite(beforeBuiltAt) && builtAt > beforeBuiltAt);
}

/**
 * CranL يكشف أدواته عبر MCP فوق HTTP. الاستجابة بصيغة SSE: أسطر `data: `
 * تحمل حمولة JSON-RPC، ونتيجة الأداة نفسها نصّ JSON بداخلها.
 */
async function cranl(tool, args = {}) {
  const res = await fetch(MCP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
    },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: tool, arguments: args },
    }),
    signal: AbortSignal.timeout(60_000),
  });

  const raw = await res.text();
  if (!res.ok) throw new Error(`CranL ${tool}: HTTP ${res.status}`);
  return decodeToolResponse(raw);
}

async function health() {
  try {
    const res = await fetch(HEALTH_URL, { signal: AbortSignal.timeout(20_000) });
    if (!res.ok) return null;
    const body = await res.json();
    // الاستجابة ملفوفة بـTransformInterceptor: { success, data: { … } }
    return body.data ?? body;
  } catch {
    return null;
  }
}

async function latestDeployment() {
  const result = await cranl('list_deployments', { app_id: APP_ID, limit: 1 });
  const list = Array.isArray(result) ? result : (result?.deployments ?? []);
  return list[0] ?? null;
}

/** CranL يكتب الكوميت في الوصف: `"Commit: 4948ef07…"`. */
function deploymentCommit(deployment) {
  return /Commit:\s*([0-9a-f]{7,40})/i.exec(deployment?.description ?? '')?.[1]?.toLowerCase() ?? null;
}

const short = (sha) => (sha ? String(sha).slice(0, 7) : '?');

async function main() {
  if (!TOKEN || !APP_ID) throw new Error('CRANL_API_TOKEN و CRANL_APP_ID مطلوبان.');
  const before = await health();
  console.log(
    `▶ قبل النشر: commit=${short(before?.commit)} uptime=${before?.uptime ?? 'غير معروف'} db=${before?.db ?? '?'}`,
  );

  if (DRY_RUN) {
    const last = await latestDeployment();
    console.log(`▶ تجربة جافّة — آخر نشر: ${last?.status} «${(last?.title ?? '').split('\n')[0]}»`);
    return;
  }

  console.log('▶ إطلاق النشر…');
  const previous = await latestDeployment();
  const triggered = await cranl('deploy_app', { app_id: APP_ID, wait: false });
  const triggeredId = triggered?.deployment_id ?? triggered?.deployment?.id;

  console.log(`▶ انتظار البناء (حتى ${DEPLOY_TIMEOUT / 1000}ث)…`);
  const buildDeadline = Date.now() + DEPLOY_TIMEOUT;
  let status = null;
  let deployment = null;
  while (Date.now() < buildDeadline) {
    await sleep(20_000);
    deployment = await latestDeployment();
    status = deployment?.status ?? null;
    console.log(`  … الحالة: ${status ?? '?'}`);
    if (!isNewDeployment(deployment, previous?.id, triggeredId)) continue;
    if (deploymentStatus(status) === 'succeeded') break;
    if (deploymentStatus(status) === 'failed') {
      throw new Error(`فشل البناء (${status}) — راجع سجل البناء في لوحة CranL.`);
    }
  }
  if (!isNewDeployment(deployment, previous?.id, triggeredId) || deploymentStatus(status) !== 'succeeded') {
    throw new Error(`انتهت المهلة والبناء ما زال «${status ?? 'غير معروف'}».`);
  }
  const expected = process.env.EXPECT_COMMIT?.trim().toLowerCase() || deploymentCommit(deployment);
  const expectedVersion = process.env.EXPECT_VERSION?.trim();
  console.log(`✔ اكتمل البناء (كوميت النشر: ${short(expected)}).`);

  console.log(`▶ التحقّق أن النطاق يخدم هذا الكوميت (حتى ${HEALTH_TIMEOUT / 1000}ث)…`);
  const trafficDeadline = Date.now() + HEALTH_TIMEOUT;
  let last = null;
  while (Date.now() < trafficDeadline) {
    await sleep(15_000);
    const now = await health();
    last = now;
    console.log(`  … db=${now?.db ?? '?'} commit=${short(now?.commit)} uptime=${now?.uptime ?? '?'}`);
    if (now?.db !== 'up') continue;

    if (trafficMatches(now, before, expected, expectedVersion)) {
      if (!expected || !now.commit) console.warn('⚠ تحقق بالإصدار ووقت بناء أحدث؛ هوية الكوميت غير متاحة.');
      console.log(`✔ النطاق يخدم ${short(now.commit)} — v${now.version ?? '?'} بُني ${now.builtAt ?? '?'}.`);
      return;
    }
  }

  if (expected && last?.commit && !sameCommit(last.commit, expected)) {
    throw new Error(
      `CranL أعلن النشر «done» لكن النطاق ما زال يخدم ${short(last.commit)} لا ${short(expected)} — ` +
        'الحاوية أُعيدت بصورة البناء السابق. أعد النشر؛ وإن تكرّر فارفع الأمر لدعم CranL بهذين الكوميتين.',
    );
  }
  throw new Error(
    'اكتمل البناء لكن النطاق لم يُثبت أنه يخدم النسخة الجديدة — قد يكون تحويل الترافيك عالقاً في CranL.',
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().catch((error) => {
  console.error(`✖ ${error.message}`);
  process.exit(1);
});
