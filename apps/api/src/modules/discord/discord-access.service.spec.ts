import { ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { DiscordAccessService } from './discord-access.service';
import {
  CHANNEL,
  DISCORD_A,
  DISCORD_B,
  FakeDiscordApi,
  GUILD,
  InMemoryDiscordRepository,
  ROLE,
} from './discord.test-doubles';

const STUDENT = '10000000-0000-4000-8000-000000000001';
const OTHER_STUDENT = '10000000-0000-4000-8000-000000000002';
const MAIA = '20000000-0000-4000-8000-000000000001';
const MAIA_COHORT_B = '20000000-0000-4000-8000-000000000002';
const LIVE_URL = `https://discord.com/channels/${GUILD}/${CHANNEL}`;

describe('DiscordAccessService', () => {
  let repo: InMemoryDiscordRepository;
  let api: FakeDiscordApi;
  let service: DiscordAccessService;

  beforeEach(() => {
    repo = new InMemoryDiscordRepository();
    api = new FakeDiscordApi();
    service = new DiscordAccessService(repo, api as never);
    repo.addConfig(MAIA);
  });

  describe('liveAccess', () => {
    it('CASE 2 — طالب غير مشترك ⇒ 403 برسالة عربية ولا نداء Discord', async () => {
      await repo.link(STUDENT, DISCORD_A);
      await expect(service.liveAccess(STUDENT, MAIA)).rejects.toBeInstanceOf(ForbiddenException);
      await expect(service.liveAccess(STUDENT, MAIA)).rejects.toThrow(/اشتراكاً فعّالاً/);
      expect(api.calls).toEqual([]);
    });

    it('CASE 3 — مشترك بلا ربط ⇒ CONNECT_REQUIRED', async () => {
      repo.entitle(STUDENT, MAIA);
      await expect(service.liveAccess(STUDENT, MAIA)).resolves.toEqual({ status: 'CONNECT_REQUIRED' });
      expect(api.calls).toEqual([]);
    });

    it('معسكر بلا تكامل مفعّل ⇒ 404 حتى للمشترك', async () => {
      repo.entitle(STUDENT, MAIA);
      repo.addConfig(MAIA, { enabled: false });
      await expect(service.liveAccess(STUDENT, MAIA)).rejects.toBeInstanceOf(NotFoundException);
    });

    it('CASE 7 — عضو في السيرفر بلا الدور ⇒ يُضاف الدور ثم رابط القناة', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A, ['999999999999999999']);

      await expect(service.liveAccess(STUDENT, MAIA)).resolves.toEqual({ status: 'READY', url: LIVE_URL });
      expect(api.rolesOf(DISCORD_A)).toContain(ROLE);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'GRANT', status: 'SYNCED', roleId: ROLE });
    });

    it('CASE 8 — ليس عضواً ⇒ RECONNECT_REQUIRED (الانضمام يحتاج رمز الطالب) ولا رابط', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);

      await expect(service.liveAccess(STUDENT, MAIA)).resolves.toEqual({ status: 'RECONNECT_REQUIRED' });
      expect(api.calls).not.toContain('addMemberRole');
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ status: 'FAILED', lastErrorCode: 'not_in_guild' });
    });

    it('CASE 9 — الدور موجود أصلاً ⇒ لا PUT مكرّر ولا خطأ، ومتساوي الأثر عند التكرار', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A, [ROLE]);

      for (let i = 0; i < 3; i += 1) {
        await expect(service.liveAccess(STUDENT, MAIA)).resolves.toEqual({ status: 'READY', url: LIVE_URL });
      }
      expect(api.calls.filter((call) => call === 'addMemberRole')).toHaveLength(0);
      expect(api.rolesOf(DISCORD_A)).toEqual([ROLE]);
      expect(repo.grants).toHaveLength(1);
    });

    it('CASE 10 — تسجيل قديم قبل Discord: الصلاحية الحالية وحدها تحكم', async () => {
      // لا صفّ في السجلّ ولا تاريخ — تسجيل صالح فقط.
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      await expect(service.liveAccess(STUDENT, MAIA)).resolves.toMatchObject({ status: 'READY' });
    });

    it('CASE 11 — 429 من Discord ⇒ 503 برسالة انتظار، والسجلّ بموعد إعادة يحترم retry_after', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      api.fail('addMemberRole', 'rate_limited', 120_000);

      const before = Date.now();
      await expect(service.liveAccess(STUDENT, MAIA)).rejects.toThrow(/مشغول/);
      const row = repo.grantFor(STUDENT, MAIA)!;
      expect(row).toMatchObject({ status: 'FAILED', lastErrorCode: 'rate_limited', attempts: 1 });
      expect(row.nextAttemptAt!.getTime()).toBeGreaterThanOrEqual(before + 120_000);
    });

    it('CASE 12 — بوت بلا Manage Roles (403) ⇒ 503 عام للطالب وسجلّ خطأ مفيد للإدارة', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      api.fail('addMemberRole', 'forbidden');
      const logged = vi.spyOn((service as unknown as { logger: { error: (m: string) => void } }).logger, 'error');

      const error = await service.liveAccess(STUDENT, MAIA).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as Error).message).not.toMatch(/forbidden|403|Manage/i);
      expect(logged).toHaveBeenCalledWith(expect.stringMatching(/Manage Roles/));
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ status: 'FAILED', lastErrorCode: 'forbidden' });
    });
  });

  describe('reconcileUser — النزع', () => {
    async function grantedStudent() {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).toContain(ROLE);
    }

    it('CASE 13 — فقدان الصلاحية (استرداد/سحب/انتهاء) ⇒ نزع الدور، ومتساوي الأثر', async () => {
      await grantedStudent();
      repo.revoke(STUDENT, MAIA);

      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE', status: 'SYNCED' });

      api.calls = [];
      await service.reconcileUser(STUDENT);
      expect(api.calls).toEqual([]);
    });

    it('لا يُنزع الدور ما دام معسكر آخر صالح يستعمل الدور نفسه', async () => {
      repo.addConfig(MAIA_COHORT_B);
      repo.entitle(STUDENT, MAIA_COHORT_B);
      await grantedStudent();
      repo.revoke(STUDENT, MAIA);

      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).toContain(ROLE);
      expect(api.calls).not.toContain('removeMemberRole');
    });

    it('تعطيل الإعداد ليس فقداناً للصلاحية ⇒ لا نزع', async () => {
      await grantedStudent();
      repo.addConfig(MAIA, { enabled: false });
      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).toContain(ROLE);
    });

    it('Discord معطّل أثناء النزع ⇒ FAILED بموعد، ثم تنجح المصالحة التالية', async () => {
      await grantedStudent();
      repo.revoke(STUDENT, MAIA);
      api.fail('removeMemberRole', 'unavailable');

      await service.reconcileUser(STUDENT);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE', status: 'FAILED' });

      api.heal();
      const later = new Date(Date.now() + 7 * 60 * 60 * 1000);
      await service.reconcileUser(STUDENT, { now: later });
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE', status: 'SYNCED' });
    });

    it('المزامنة الهادئة لا تنادي Discord حين يطابق السجلّ الصلاحية', async () => {
      await grantedStudent();
      api.calls = [];
      await service.reconcileUser(STUDENT);
      expect(api.calls).toEqual([]);
    });

    it('تغيير دور المعسكر من الأدمن ⇒ نزع القديم ومنح الجديد', async () => {
      await grantedStudent();
      const NEW_ROLE = '1549433883014209999';
      repo.addConfig(MAIA, { roleId: NEW_ROLE });
      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).toEqual([NEW_ROLE]);
    });
  });

  describe('unlink', () => {
    it('ينزع أدوار إترا من الحساب القديم ثم يحذف الربط', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A, ['777777777777777777']);
      await service.reconcileUser(STUDENT);

      await expect(service.unlink(STUDENT)).resolves.toEqual({ connected: false });
      expect(api.rolesOf(DISCORD_A)).toEqual(['777777777777777777']);
      expect(await repo.findAccountByUserId(STUDENT)).toBeNull();
    });

    it('يرفض الإلغاء إن تعذّر نزع الدور — لا يبقى دور فعّال على حساب يُفصل', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      await service.reconcileUser(STUDENT);
      api.fail('removeMemberRole', 'unavailable');

      await expect(service.unlink(STUDENT)).rejects.toBeInstanceOf(ServiceUnavailableException);
      expect(await repo.findAccountByUserId(STUDENT)).not.toBeNull();
      expect(api.rolesOf(DISCORD_A)).toContain(ROLE);
    });

    it('بعد الإلغاء ثم ربط حساب آخر يُمنح الدور للجديد وحده', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      api.joinMember(DISCORD_B);
      await service.reconcileUser(STUDENT);
      await service.unlink(STUDENT);

      await repo.link(STUDENT, DISCORD_B);
      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(api.rolesOf(DISCORD_B)).toContain(ROLE);
    });
  });

  describe('تزامن المنح مع فكّ الربط', () => {
    const tick = () => new Promise((resolve) => setImmediate(resolve));

    function gate<K extends 'getGuildMember' | 'addMemberRole'>(op: K, during?: () => Promise<void>) {
      let release!: () => void;
      const opened = new Promise<void>((resolve) => (release = resolve));
      const original = api[op].bind(api) as (...args: unknown[]) => Promise<unknown>;
      (api as unknown as Record<string, unknown>)[op] = async (...args: unknown[]) => {
        const result = await original(...args);
        await during?.();
        await opened;
        return result;
      };
      return release;
    }

    it('فكّ الربط ينتظر مزامنة جارية ثم ينزع ما منحته — لا دور يبقى بعد حذف الربط', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      const release = gate('getGuildMember');

      const reconcile = service.reconcileUser(STUDENT);
      await tick();
      const unlink = service.unlink(STUDENT);
      await tick();
      // القفل: الحذف لم يسبق المزامنة التي قرأت الحساب قبله.
      expect(await repo.findAccountByUserId(STUDENT)).not.toBeNull();

      release();
      await Promise.all([reconcile, unlink]);
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(await repo.findAccountByUserId(STUDENT)).toBeNull();
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE', status: 'SYNCED' });

      // والمزامنة التالية لا تعيده ولا تتجاهل شيئاً.
      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
    });

    it('دورٌ على حساب لم يعد مربوطاً يُنزع ولو بقي الاشتراك سارياً', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      await service.reconcileUser(STUDENT);
      // سباق من نسخة أخرى: الربط حُذف دون المرور بالقفل ودون نزع.
      await repo.deleteAccount(STUDENT);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'GRANT', status: 'SYNCED' });

      await service.reconcileUser(STUDENT);
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE', status: 'SYNCED' });
    });

    it('فُكّ الربط أثناء PUT الدور (بلا قفل مشترك) ⇒ يُنزع فوراً بعد المنح', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      const release = gate('addMemberRole', () => repo.deleteAccount(STUDENT));
      release();

      const outcomes = await service.reconcileUser(STUDENT);
      expect(outcomes.get(MAIA)).toEqual({ kind: 'FAILED', code: 'unlinked' });
      expect(api.rolesOf(DISCORD_A)).not.toContain(ROLE);
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ action: 'REVOKE' });
    });

    it('عمليات مستخدمَين مختلفين لا ينتظر أحدهما الآخر', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.joinMember(DISCORD_A);
      const release = gate('getGuildMember');
      const slow = service.reconcileUser(STUDENT);
      await tick();
      await expect(service.unlink(OTHER_STUDENT)).resolves.toEqual({ connected: false });
      release();
      await slow;
    });
  });

  describe('entitlementChanged', () => {
    it('CASE 14 — لا يرمي أبداً ولا يُنتظر، حتى وDiscord معطّل كلياً', async () => {
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      api.fail('getGuildMember', 'unavailable');
      expect(() => service.entitlementChanged(STUDENT)).not.toThrow();
      await new Promise((resolve) => setImmediate(resolve));
      await new Promise((resolve) => setImmediate(resolve));
      expect(repo.grantFor(STUDENT, MAIA)).toMatchObject({ status: 'FAILED' });
    });

    it('بلا توكن بوت على الخادم ⇒ خامل تماماً', async () => {
      api.isBotConfigured = false;
      repo.entitle(STUDENT, MAIA);
      await repo.link(STUDENT, DISCORD_A);
      service.entitlementChanged(STUDENT);
      await new Promise((resolve) => setImmediate(resolve));
      expect(api.calls).toEqual([]);
      expect(repo.grants).toEqual([]);
    });
  });

  it('المشترك الجديد المربوط مسبقاً (CASE 5) يأخذ الدور بالمزامنة التي يطلقها التسجيل', async () => {
    await repo.link(OTHER_STUDENT, DISCORD_B);
    api.joinMember(DISCORD_B);
    await service.reconcileUser(OTHER_STUDENT);
    expect(api.rolesOf(DISCORD_B)).toEqual([]);

    repo.entitle(OTHER_STUDENT, MAIA); // الشراء
    await service.reconcileUser(OTHER_STUDENT);
    expect(api.rolesOf(DISCORD_B)).toEqual([ROLE]);
  });

  it('accountView وcourseStatus لا يكشفان معرّفات السيرفر أو الدور', async () => {
    repo.entitle(STUDENT, MAIA);
    await repo.link(STUDENT, DISCORD_A);
    const payload = JSON.stringify([
      await service.accountView(STUDENT),
      await service.courseStatus(STUDENT, MAIA),
    ]);
    expect(payload).not.toContain(GUILD);
    expect(payload).not.toContain(ROLE);
    expect(payload).not.toContain(CHANNEL);
  });
});
