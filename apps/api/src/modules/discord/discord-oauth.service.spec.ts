import { createHash } from 'node:crypto';
import { beforeEach, describe, expect, it } from 'vitest';
import { DiscordAccessService } from './discord-access.service';
import { DiscordOAuthService, discordReturnPath } from './discord-oauth.service';
import {
  DISCORD_A,
  DISCORD_B,
  FakeDiscordApi,
  GUILD,
  InMemoryDiscordRepository,
  ROLE,
} from './discord.test-doubles';

const STUDENT = '10000000-0000-4000-8000-000000000001';
const SECOND_STUDENT = '10000000-0000-4000-8000-000000000002';
const MAIA = '20000000-0000-4000-8000-000000000001';

describe('DiscordOAuthService', () => {
  let repo: InMemoryDiscordRepository;
  let api: FakeDiscordApi;
  let oauth: DiscordOAuthService;

  beforeEach(() => {
    repo = new InMemoryDiscordRepository();
    api = new FakeDiscordApi();
    const access = new DiscordAccessService(repo, api as never);
    oauth = new DiscordOAuthService(repo, api as never, access);
    repo.addConfig(MAIA);
    api.tokens.set('token-for-code-a', { id: DISCORD_A, username: 'student_a' });
    api.tokens.set('token-for-code-b', { id: DISCORD_B, username: 'student_b' });
  });

  async function begin(userId = STUDENT, courseId: string | null = MAIA) {
    return oauth.start(userId, courseId);
  }

  it('state عشوائي قوي، ولا يُحفظ إلا بصمته مربوطةً بالمستخدم ومهلة قصيرة', async () => {
    const { state, url } = await begin();
    expect(state).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(url).toContain(state);
    const stored = repo.states[0]!;
    expect(stored.stateHash).toBe(createHash('sha256').update(state).digest('hex'));
    expect(JSON.stringify(repo.states)).not.toContain(state);
    expect(stored.userId).toBe(STUDENT);
    expect(stored.expiresAt.getTime() - Date.now()).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it('CASE 4 + 8 — عودة صالحة ⇒ يُحفظ الحساب، ينضمّ للسيرفر، يأخذ الدور، ويُسحب الرمز', async () => {
    repo.entitle(STUDENT, MAIA);
    const { state } = await begin();

    const result = await oauth.complete({ state, cookieState: state, code: 'code-a' });

    expect(result).toEqual({ outcome: 'connected', returnPath: `/student/bootcamps/${MAIA}` });
    expect(await repo.findAccountByUserId(STUDENT)).toMatchObject({ discordUserId: DISCORD_A, username: 'student_a' });
    expect(api.rolesOf(DISCORD_A)).toEqual([ROLE]);
    expect(api.revoked).toEqual(['token-for-code-a']);
    expect(JSON.stringify([repo.accounts, repo.grants])).not.toContain('token-for-code-a');
  });

  it('CASE 7 — عضو قائم في السيرفر (204) ليس خطأ', async () => {
    repo.entitle(STUDENT, MAIA);
    api.joinMember(DISCORD_A, ['123456789012345678']);
    const { state } = await begin();
    await expect(oauth.complete({ state, cookieState: state, code: 'code-a' })).resolves.toMatchObject({
      outcome: 'connected',
    });
    expect(api.rolesOf(DISCORD_A)).toEqual(['123456789012345678', ROLE]);
  });

  it('CASE 5 — state مُعاد استعماله ⇒ مرفوض', async () => {
    const { state } = await begin();
    await oauth.complete({ state, cookieState: state, code: 'code-a' });
    await expect(oauth.complete({ state, cookieState: state, code: 'code-a' })).resolves.toMatchObject({
      outcome: 'invalid_state',
    });
  });

  it('CASE 5 — state لا يطابق كوكي المتصفح، أو مفقود، أو منتهٍ ⇒ مرفوض بلا تبادل رمز', async () => {
    const { state } = await begin();
    const other = await begin();
    expect((await oauth.complete({ state, cookieState: other.state, code: 'code-a' })).outcome).toBe('invalid_state');
    expect((await oauth.complete({ state, code: 'code-a' })).outcome).toBe('invalid_state');
    expect((await oauth.complete({ state: 'forged', cookieState: 'forged', code: 'code-a' })).outcome).toBe(
      'invalid_state',
    );

    repo.states.forEach((row) => (row.expiresAt = new Date(Date.now() - 1)));
    expect((await oauth.complete({ state: other.state, cookieState: other.state, code: 'code-a' })).outcome).toBe(
      'invalid_state',
    );
    expect(api.calls).not.toContain('exchangeCode');
    expect(repo.accounts).toEqual([]);
  });

  it('CASE 6 — حساب Discord مربوط بطالب آخر ⇒ مرفوض دون كشف صاحبه', async () => {
    await repo.link(SECOND_STUDENT, DISCORD_A);
    const { state } = await begin();
    const result = await oauth.complete({ state, cookieState: state, code: 'code-a' });
    expect(result.outcome).toBe('already_linked');
    expect(await repo.findAccountByUserId(STUDENT)).toBeNull();
    expect((await repo.findAccountByDiscordId(DISCORD_A))!.userId).toBe(SECOND_STUDENT);
  });

  it('رفض الطالب على شاشة Discord ⇒ denied ويُستهلك الـstate', async () => {
    const { state } = await begin();
    expect((await oauth.complete({ state, cookieState: state, error: 'access_denied' })).outcome).toBe('denied');
    expect(repo.states[0]!.consumedAt).not.toBeNull();
  });

  it('ربط حساب مختلف: يُنزع دور القديم أولاً، وإن تعذّر يُرفض الربط الجديد', async () => {
    repo.entitle(STUDENT, MAIA);
    let { state } = await begin();
    await oauth.complete({ state, cookieState: state, code: 'code-a' });
    expect(api.rolesOf(DISCORD_A)).toEqual([ROLE]);

    api.fail('removeMemberRole', 'unavailable');
    ({ state } = await begin());
    expect((await oauth.complete({ state, cookieState: state, code: 'code-b' })).outcome).toBe('unlink_failed');
    expect((await repo.findAccountByUserId(STUDENT))!.discordUserId).toBe(DISCORD_A);

    api.heal();
    ({ state } = await begin());
    expect((await oauth.complete({ state, cookieState: state, code: 'code-b' })).outcome).toBe('connected');
    expect(api.rolesOf(DISCORD_A)).toEqual([]);
    expect(api.rolesOf(DISCORD_B)).toEqual([ROLE]);
  });

  it('غادر السيرفر ثم أعاد الربط من الملف الشخصي ⇒ يعود الدور فوراً متجاوزاً مهلة الفشل', async () => {
    repo.entitle(STUDENT, MAIA);
    let { state } = await begin(STUDENT, null);
    await oauth.complete({ state, cookieState: state, code: 'code-a' });
    expect(api.rolesOf(DISCORD_A)).toEqual([ROLE]);

    // غادر السيرفر، وضغط «إعادة المزامنة» ⇒ فشل not_in_guild بمهلة ٦ ساعات.
    api.members.delete(`${GUILD}:${DISCORD_A}`);
    const access = new DiscordAccessService(repo, api as never);
    await access.reconcileUser(STUDENT, { verifyAll: true });
    const row = repo.grantFor(STUDENT, MAIA)!;
    expect(row).toMatchObject({ status: 'FAILED', lastErrorCode: 'not_in_guild' });
    expect(row.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now() + 60 * 60 * 1000);

    // «إعادة الربط» من الملف الشخصي (بلا معسكر).
    ({ state } = await begin(STUDENT, null));
    const result = await oauth.complete({ state, cookieState: state, code: 'code-a' });

    expect(result).toEqual({ outcome: 'connected', returnPath: '/student/profile' });
    expect(api.rolesOf(DISCORD_A)).toEqual([ROLE]);
    expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ status: 'SYNCED', nextAttemptAt: null });
  });

  it('إعادة ربط من الملف الشخصي تعجز عن ضمّه للسيرفر ⇒ reconnect لا «نجاح» كاذب', async () => {
    repo.entitle(STUDENT, MAIA);
    api.fail('addGuildMember', 'forbidden');
    const { state } = await begin(STUDENT, null);
    const result = await oauth.complete({ state, cookieState: state, code: 'code-a' });
    expect(result.outcome).toBe('reconnect');
  });

  it('ربط من صفحة الحساب بلا اشتراك: ينضمّ للسيرفر الرسمي بلا دور', async () => {
    const { state } = await begin(STUDENT, null);
    const result = await oauth.complete({ state, cookieState: state, code: 'code-a' });
    expect(result).toEqual({ outcome: 'connected', returnPath: '/student/profile' });
    expect(api.rolesOf(DISCORD_A, GUILD)).toEqual([]);
  });

  it('فشل تبادل الرمز ⇒ discord_error بلا ربط', async () => {
    api.fail('exchangeCode', 'unavailable');
    const { state } = await begin();
    expect((await oauth.complete({ state, cookieState: state, code: 'code-a' })).outcome).toBe('discord_error');
    expect(repo.accounts).toEqual([]);
  });

  it('صفحة العودة من قائمة مسموحة وحدها — لا مسار حرّ', () => {
    expect(discordReturnPath(MAIA)).toBe(`/student/bootcamps/${MAIA}`);
    expect(discordReturnPath('//evil.example')).toBe('/student/profile');
    expect(discordReturnPath('https://evil.example')).toBe('/student/profile');
    expect(discordReturnPath(null)).toBe('/student/profile');
  });
});
