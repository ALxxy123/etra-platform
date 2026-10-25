const API = 'C:/Users/Gamer/Desktop/etra-platform/apps/api/node_modules';
const { PrismaClient } = require(API + '/@prisma/client');
const { PrismaPg } = require(API + '/@prisma/adapter-pg');
const url = process.env.DATABASE_URL;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function scenario(name, n, holdMs, sameKey, opts) {
  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
  await prisma.$connect();
  const t0 = Date.now(); const lat = []; const errs = {};
  let healthMax = 0, stop = false;
  const probe = (async () => { while (!stop) { const s = Date.now(); try { await prisma.$queryRaw`SELECT 1`; } catch { } healthMax = Math.max(healthMax, Date.now() - s); await sleep(250); } })();
  const jobs = Array.from({ length: n }, (_, i) => (async () => {
    const s = Date.now();
    try {
      await prisma.$transaction(async (tx) => {
        await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${sameKey ? 1 : i + 1000})`);
        await tx.$executeRawUnsafe(`SELECT pg_sleep(${holdMs / 1000})`);
      }, opts);
      lat.push(Date.now() - s);
    } catch (e) { errs[e.code || e.name] = (errs[e.code || e.name] || 0) + 1; }
  })());
  await Promise.all(jobs); stop = true; await probe;
  lat.sort((a, b) => a - b);
  console.log(JSON.stringify({ name, n, ok: lat.length, errors: errs, wallMs: Date.now() - t0, p50: lat[Math.floor(lat.length / 2)] ?? null, p95: lat[Math.floor(lat.length * .95)] ?? null, healthProbeMaxMs: healthMax }));
  await prisma.$disconnect();
}
(async () => {
  await scenario('S1 contended key, Prisma defaults (maxWait 2s/timeout 5s)', 60, 100, true, undefined);
  await scenario('S2 contended key, maxWait 30s/timeout 30s', 60, 100, true, { maxWait: 30000, timeout: 30000 });
  await scenario('S3 independent keys, defaults', 60, 100, false, undefined);
  await scenario('S4 contended key, 25 requests, defaults', 25, 100, true, undefined);
})();
