import { describe, expect, it, vi } from 'vitest';
import { DiscordApiClient, DiscordApiError } from './discord-api.client';
import { discordChannelUrl, isSnowflake, snowflakeSchema } from './discord-snowflake';

const GUILD = '1430471371871223904';
const ROLE = '1549433883014201496';
const CHANNEL = '1521161140611186758';
const USER = '1100000000000000001';
const BOT_TOKEN = 'bot-token-SECRET-value-never-logged';
const CLIENT_SECRET = 'client-SECRET-value-never-logged';

function client(env: Record<string, string | undefined> = {}) {
  const values: Record<string, string | undefined> = {
    DISCORD_CLIENT_ID: '1549426315113791619',
    DISCORD_CLIENT_SECRET: CLIENT_SECRET,
    DISCORD_BOT_TOKEN: BOT_TOKEN,
    DISCORD_GUILD_ID: GUILD,
    DISCORD_REDIRECT_URI: 'https://etra.sa/api/integrations/discord/callback',
    ...env,
  };
  const api = new DiscordApiClient({ get: (key: string) => values[key] } as never);
  const fetchMock = vi.fn<typeof fetch>();
  api.fetchImpl = fetchMock;
  api.sleep = vi.fn().mockResolvedValue(undefined);
  return { api, fetchMock };
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
const empty = (status: number) => new Response(null, { status });

describe('CASE 15 — معرّفات Discord نصوص بدقّة كاملة', () => {
  it('Number() يُفسدها — ولذلك لا تُحوَّل أبداً', () => {
    expect(String(Number(ROLE))).not.toBe(ROLE);
    expect(Number(ROLE) > Number.MAX_SAFE_INTEGER).toBe(true);
  });

  it('التحقق نصّي ويُبقي القيمة كما هي', () => {
    expect(snowflakeSchema.parse(` ${ROLE} `)).toBe(ROLE);
    expect(isSnowflake(ROLE)).toBe(true);
    expect(isSnowflake(Number(ROLE))).toBe(false);
    expect(() => snowflakeSchema.parse('1e18')).toThrow();
    expect(discordChannelUrl(GUILD, CHANNEL)).toBe(
      'https://discord.com/channels/1430471371871223904/1521161140611186758',
    );
  });

  it('المسارات والأدوار المقروءة تبقى نصوصاً حرفياً', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(200, { roles: [ROLE] })).mockResolvedValueOnce(empty(204));
    const member = await api.getGuildMember(GUILD, USER);
    expect(member!.roles[0]).toBe(ROLE);
    await api.addMemberRole(GUILD, USER, ROLE);
    expect(String(fetchMock.mock.calls[1]![0])).toBe(
      `https://discord.com/api/v10/guilds/${GUILD}/members/${USER}/roles/${ROLE}`,
    );
  });
});

describe('DiscordApiClient', () => {
  it('رابط التفويض: Code flow بنطاقَي identify وguilds.join وstate — بلا السرّ', () => {
    const url = new URL(client().api.authorizeUrl('state-123'));
    expect(url.origin + url.pathname).toBe('https://discord.com/oauth2/authorize');
    expect(url.searchParams.get('response_type')).toBe('code');
    expect(url.searchParams.get('scope')).toBe('identify guilds.join');
    expect(url.searchParams.get('state')).toBe('state-123');
    expect(url.searchParams.get('client_id')).toBe('1549426315113791619');
    expect(url.toString()).not.toContain(CLIENT_SECRET);
  });

  it('غير مهيّأ حين يغيب سرّ أو يكون المعرّف معطوباً', () => {
    expect(client({ DISCORD_CLIENT_SECRET: '' }).api.isOAuthConfigured).toBe(false);
    expect(client({ DISCORD_CLIENT_ID: '12ab' }).api.isOAuthConfigured).toBe(false);
    expect(client({ DISCORD_REDIRECT_URI: 'not a url' }).api.isOAuthConfigured).toBe(false);
    expect(client({ DISCORD_BOT_TOKEN: undefined }).api.isBotConfigured).toBe(false);
  });

  it('تبادل الرمز يرفض ردّاً بلا guilds.join', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(200, { access_token: 'x', scope: 'identify' }));
    await expect(api.exchangeCode('code')).rejects.toBeInstanceOf(DiscordApiError);
  });

  it('الانضمام: 201 = أُضيف، 204 = عضو أصلاً — والطلب بتوكن البوت ورمز الطالب في الجسم', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(201, {})).mockResolvedValueOnce(empty(204));
    await expect(api.addGuildMember(GUILD, USER, 'user-token')).resolves.toBe('added');
    await expect(api.addGuildMember(GUILD, USER, 'user-token')).resolves.toBe('already_member');
    const init = fetchMock.mock.calls[0]![1]!;
    expect((init.headers as Record<string, string>).Authorization).toBe(`Bot ${BOT_TOKEN}`);
    expect(JSON.parse(String(init.body))).toEqual({ access_token: 'user-token' });
  });

  it('Unknown Member (404/10007) ⇒ null لا خطأ', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(404, { code: 10007, message: 'Unknown Member' }));
    await expect(api.getGuildMember(GUILD, USER)).resolves.toBeNull();
  });

  it('نزع دور غائب (404) ⇒ absent متساوي الأثر', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(404, { code: 10011, message: 'Unknown Role' }));
    await expect(api.removeMemberRole(GUILD, USER, ROLE)).resolves.toBe('absent');
  });

  it('CASE 11 — 429 قصير يُعاد مرّة واحدة بعد retry_after', async () => {
    const { api, fetchMock } = client();
    fetchMock
      .mockResolvedValueOnce(json(429, { retry_after: 0.4, global: false }))
      .mockResolvedValueOnce(empty(204));
    await expect(api.addMemberRole(GUILD, USER, ROLE)).resolves.toBeUndefined();
    expect(api.sleep).toHaveBeenCalledWith(400);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('CASE 11 — 429 طويل لا يُنتظر داخل الطلب: rate_limited بموعده، ولا حلقة', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValue(json(429, { retry_after: 30 }, { 'retry-after': '30' }));
    const error = (await api.addMemberRole(GUILD, USER, ROLE).catch((e: unknown) => e)) as DiscordApiError;
    expect(error.kind).toBe('rate_limited');
    expect(error.retryAfterMs).toBe(30_000);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockReset();
    fetchMock
      .mockResolvedValueOnce(json(429, { retry_after: 1 }))
      .mockResolvedValueOnce(json(429, { retry_after: 1 }));
    await expect(api.addMemberRole(GUILD, USER, ROLE)).rejects.toMatchObject({ kind: 'rate_limited' });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [500, 'unavailable'],
    [503, 'unavailable'],
  ] as const)('HTTP %i ⇒ %s', async (status, kind) => {
    const { api, fetchMock } = client();
    fetchMock.mockResolvedValueOnce(json(status, { code: 50013, message: 'Missing Permissions' }));
    await expect(api.addMemberRole(GUILD, USER, ROLE)).rejects.toMatchObject({ kind });
  });

  it('انقطاع الشبكة ⇒ unavailable، ورسالة الخطأ لا تحمل أي سرّ ولا ردّاً خاماً', async () => {
    const { api, fetchMock } = client();
    fetchMock.mockRejectedValueOnce(new Error(`connect failed Authorization: Bot ${BOT_TOKEN}`));
    const error = (await api.addMemberRole(GUILD, USER, ROLE).catch((e: unknown) => e)) as DiscordApiError;
    expect(error.kind).toBe('unavailable');
    expect(error.message).not.toContain(BOT_TOKEN);

    fetchMock.mockResolvedValueOnce(json(403, { message: 'Missing Permissions', code: 50013 }));
    const denied = (await api.addMemberRole(GUILD, USER, ROLE).catch((e: unknown) => e)) as DiscordApiError;
    expect(denied.message).not.toContain('Missing Permissions');
    expect(denied.message).not.toContain(BOT_TOKEN);
  });

  it('معرّف غير صالح لا يصل إلى الشبكة', async () => {
    const { api, fetchMock } = client();
    await expect(api.addMemberRole(GUILD, '../../users/@me', ROLE)).rejects.toBeInstanceOf(DiscordApiError);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
