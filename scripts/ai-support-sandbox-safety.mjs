import { fileURLToPath } from 'node:url';
import path from 'node:path';

export const root = fileURLToPath(new URL('..', import.meta.url));
export const databaseUrl = 'postgresql://etra_ai_sandbox:local-synthetic-only-password@127.0.0.1:55432/etra_ai_support_sandbox?sslmode=disable';
export const project = 'etra-ai-support-sandbox';
export const adminId = 'a1500000-0000-4000-8000-000000000001';
export const jwtSecret = 'isolated-local-ai-sandbox-jwt-secret-only';
export const apiUrl = 'http://127.0.0.1:4401/api';

export function assertSandboxUrl(value) {
  // Exact match also excludes Unix sockets, query overrides, alternate roles,
  // and migration/owner/shadow URLs. There is deliberately no environment fallback.
  if (value !== databaseUrl) throw new Error('Only the fixed isolated AI sandbox database URL is allowed.');
  return value;
}

export function sandboxEnv(ambient = process.env, mode = 'off') {
  if (!['off', 'test'].includes(mode)) throw new Error('Invalid sandbox mode.');
  const env = {};
  // Never inherit production credentials, NODE_OPTIONS preload hooks or .env files.
  for (const key of ['PATH', 'Path', 'SystemRoot', 'SYSTEMROOT', 'WINDIR', 'COMSPEC', 'PATHEXT', 'TEMP', 'TMP', 'TMPDIR', 'LOCALAPPDATA', 'APPDATA', 'USERPROFILE', 'HOME']) {
    if (ambient[key] !== undefined) env[key] = ambient[key];
  }
  Object.assign(env, {
    NODE_ENV: 'development', DATABASE_URL: databaseUrl,
    MIGRATE_DATABASE_URL: databaseUrl, SHADOW_DATABASE_URL: '',
    DOTENV_CONFIG_PATH: path.join(root, 'scripts', 'ai-support-sandbox-no-env-file'),
    AI_SUPPORT_MODE: mode, REDIS_ENABLED: 'false', LIFECYCLE_MODE: 'off',
    MESSAGE_CHANNEL_PROVIDER: 'none', PAYMENT_GATEWAY: 'mock', TABBY_ENABLED: 'false',
    JWT_ACCESS_SECRET: jwtSecret, WEB_ORIGIN: 'http://127.0.0.1:4401',
    API_PUBLIC_URL: apiUrl, AI_SUPPORT_SANDBOX_DATABASE_URL: databaseUrl,
    AI_SUPPORT_SANDBOX_OPT_IN: 'synthetic-local-only',
    AI_SUPPORT_MAX_COMPLETION_TOKENS: '500',
  });
  return env;
}

export function dockerArgs(args) {
  // Force a local daemon socket. An ambient Docker context cannot select a remote host.
  const host = process.platform === 'win32'
    ? 'npipe:////./pipe/dockerDesktopLinuxEngine' : 'unix:///var/run/docker.sock';
  return ['--host', host, ...args];
}
