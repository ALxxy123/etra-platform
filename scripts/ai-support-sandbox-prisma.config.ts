import path from 'node:path';
import { defineConfig } from '../apps/api/node_modules/prisma/config';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
// No dotenv import and no ambient datasource override, including migration owner URLs.
export default defineConfig({
  schema: path.join(root, 'apps/api/prisma/schema.prisma'),
  migrations: { path: path.join(root, 'apps/api/prisma/migrations') },
  datasource: {
    url: 'postgresql://etra_ai_sandbox:local-synthetic-only-password@127.0.0.1:55432/etra_ai_support_sandbox?sslmode=disable',
  },
});
