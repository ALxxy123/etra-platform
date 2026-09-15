import { describe, expect, it } from 'vitest';
import { DiscordSyncScheduler } from './discord-sync.scheduler';

const MINUTE = 60_000;

/**
 * المسح الدوري يستكمل من موضع توقّفه: مع بطء مستمر يتجاوز السقف في كل دورة
 * يجب أن يصل في النهاية إلى **كل** مستخدم — لا أن يعيد أوائل القائمة إلى الأبد.
 */
describe('DiscordSyncScheduler', () => {
  function setup(total: number, minutesPerUser: number) {
    const users = Array.from({ length: total }, (_, i) => `user-${String(i).padStart(4, '0')}`);
    let now = 0;
    const seen: string[] = [];
    const repo = {
      listSyncCandidates: async (after: string | null, limit: number) =>
        users.filter((id) => !after || id > after).slice(0, limit),
    };
    const access = {
      reconcileUser: async (id: string) => {
        seen.push(id);
        now += minutesPerUser * MINUTE;
        return new Map();
      },
    };
    const scheduler = new DiscordSyncScheduler(repo as never, access as never, { isBotConfigured: true } as never);
    scheduler.clock = () => now;
    return { scheduler, seen, users };
  }

  it('يستكمل بعد آخر مستخدم عولج ولا يبدأ من أول القائمة', async () => {
    const { scheduler, seen, users } = setup(12, 1);
    await scheduler.reconcileAll();
    expect(seen).toEqual(users.slice(0, 5));

    await scheduler.reconcileAll();
    expect(seen.slice(5)).toEqual(users.slice(5, 10));

    await scheduler.reconcileAll();
    expect(seen.slice(10)).toEqual(users.slice(10, 12));
    expect(new Set(seen)).toEqual(new Set(users));

    // أتمّ القائمة ⇒ الدورة التالية من أولها.
    await scheduler.reconcileAll();
    expect(seen[12]).toBe(users[0]);
  });

  it('يعبر حدود الصفحات (١٠٠) ويصل إلى آخر المستخدمين مع البطء المستمر', async () => {
    const { scheduler, seen, users } = setup(230, 0.5);
    for (let run = 0; run < 40 && new Set(seen).size < users.length; run += 1) {
      await scheduler.reconcileAll();
    }
    expect(new Set(seen).size).toBe(users.length);
  });

  it('دورة سريعة تمسح القائمة كاملة في مرّة واحدة', async () => {
    const { scheduler, seen, users } = setup(250, 0);
    await scheduler.reconcileAll();
    expect(seen).toEqual(users);
  });
});
