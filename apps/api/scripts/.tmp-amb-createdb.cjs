// Temporary local helper (not committed): creates throwaway local databases.
const { Client } = require('pg');
(async () => {
  const c = new Client({ connectionString: 'postgresql://postgres@127.0.0.1:55432/postgres' });
  await c.connect();
  for (const name of process.argv.slice(2)) {
    if (!/^[a-z_]+$/.test(name)) throw new Error('bad name');
    await c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await c.query(`CREATE DATABASE ${name}`);
    console.log('created', name);
  }
  await c.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
