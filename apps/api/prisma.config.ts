import 'dotenv/config';
import path from 'node:path';
import { defineConfig, env } from 'prisma/config';

/**
 * Prisma 7 config — بديل `datasource.url` في schema.prisma وبديل مفتاح `prisma`
 * في package.json. يُحمّل `.env` يدوياً لأن prisma.config.ts لا يحمّله تلقائياً.
 */
export default defineConfig({
  schema: path.join('prisma', 'schema.prisma'),
  migrations: {
    seed: `ts-node --compiler-options {"module":"CommonJS"} prisma/seed.ts`,
  },
  datasource: {
    url: env('DATABASE_URL'),
  },
});
