import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertSandboxUrl, databaseUrl, sandboxEnv, dockerArgs } from './ai-support-sandbox-safety.mjs';

test('sandbox never uses ambient production credentials or enables outbound services', () => {
  const env = sandboxEnv({ PATH: 'safe-path', DATABASE_URL: 'postgresql://production.invalid/prod', MIGRATE_DATABASE_URL: 'postgresql://production.invalid/owner', NODE_OPTIONS: '--require malicious', WHATSAPP_TOKEN: 'private', OPENROUTER_API_KEY: 'private', DISCORD_BOT_TOKEN: 'private', PAYMENT_GATEWAY: 'streampay', RESEND_API_KEY: 'private', DOCKER_HOST: 'tcp://remote.invalid' });
  assert.equal(env.DATABASE_URL, databaseUrl);
  assert.equal(env.MIGRATE_DATABASE_URL, databaseUrl);
  assert.equal(env.AI_SUPPORT_MODE, 'off');
  assert.equal(env.MESSAGE_CHANNEL_PROVIDER, 'none');
  assert.equal(env.REDIS_ENABLED, 'false');
  assert.equal(env.LIFECYCLE_MODE, 'off');
  assert.equal(env.PAYMENT_GATEWAY, 'mock');
  assert.equal(env.TABBY_ENABLED, 'false');
  for (const key of ['NODE_OPTIONS', 'WHATSAPP_TOKEN', 'OPENROUTER_API_KEY', 'DISCORD_BOT_TOKEN', 'RESEND_API_KEY', 'DOCKER_HOST']) assert.equal(env[key], undefined);
});

test('database assertion rejects every non-exact endpoint and datasource override', () => {
  assert.equal(assertSandboxUrl(databaseUrl), databaseUrl);
  for (const value of [undefined, '', databaseUrl.replace('55432', '5432'), databaseUrl.replace('127.0.0.1', 'production.invalid'), databaseUrl.replace('etra_ai_support_sandbox?', 'etra_platform?'), `${databaseUrl}&host=production.invalid`]) {
    assert.throws(() => assertSandboxUrl(value));
  }
});

test('Docker commands use only a local socket and preserve argument boundaries', () => {
  const args = dockerArgs(['compose', 'config']);
  assert.equal(args[0], '--host');
  assert.match(args[1], /^(npipe:|unix:)/);
  assert.deepEqual(args.slice(2), ['compose', 'config']);
  assert.throws(() => sandboxEnv({}, 'live'));
});
