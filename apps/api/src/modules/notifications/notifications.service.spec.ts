import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../database/prisma/prisma.service';
import type { RealtimeGateway } from '../realtime/realtime.gateway';
import type { GuidanceAccessService } from '../guidance/core/guidance-access.service';
import type { GuidanceAvailabilityService } from '../guidance/core/guidance-availability.service';
import { NotificationsService } from './notifications.service';

function fixture(ids: string[] = [], tracks: string[] = []) {
  const count = vi.fn(async (_args: { where: unknown }) => 0);
  const findFirst = vi.fn(async () => null);
  const emitToUser = vi.fn();
  const prisma = {
    user: { findUnique: vi.fn(async () => ({ role: 'MENTOR' })) },
    notification: { count, findFirst, upsert: vi.fn(async (args: { create: object }) => ({ id: 'notice', ...args.create })) },
    guidanceLabAttempt: { findMany: vi.fn(async () => [{ id: 'bound-attempt' }]) },
  };
  const access = { activeEnrollmentIds: vi.fn(async () => ids), visibleTrackIds: vi.fn(async () => tracks) };
  const service = new NotificationsService(prisma as unknown as PrismaService, { emitToUser } as unknown as RealtimeGateway, access as unknown as GuidanceAccessService, { isAvailable: async () => true } as GuidanceAvailabilityService);
  return { service, count, findFirst, emitToUser };
}
describe('notification revocation boundary', () => {
  it('no remaining scope produces only ordinary predicates, never an empty nested OR that can normalize into all Guidance notices', async () => {
    const { service, count } = fixture();
    await service.unreadCount('mentor');
    const where = count.mock.calls[0]?.[0];
    expect(JSON.stringify(where)).not.toContain('"OR":[]');
    expect(where).toEqual({ where: { userId: 'mentor', isRead: false, OR: [{ dedupeKey: null }, { AND: [{ NOT: { dedupeKey: { startsWith: 'guidance-' } } }, { NOT: { dedupeKey: { startsWith: 'lab-submitted:' } } }] }] } });
  });
  it('legacy lab notices are visible only through an actual attempt bound to an authorized enrollment', async () => {
    const { service, count } = fixture(['enrollment']);
    await service.unreadCount('mentor');
    expect(JSON.stringify(count.mock.calls[0]?.[0])).toContain('lab-submitted:bound-attempt');
  });
  it('suppresses late legacy lab socket emissions after revocation', async () => {
    const { service, emitToUser, findFirst } = fixture();
    await service.create({ userId: 'mentor', type: 'SYSTEM', title: 'تسليم خاص', message: 'أثر قديم', dedupeKey: 'lab-submitted:attempt' });
    expect(findFirst).toHaveBeenCalled();
    expect(emitToUser).not.toHaveBeenCalled();
  });
  it('ordinary platform notifications still emit without Guidance scope', async () => {
    const { service, emitToUser, findFirst } = fixture();
    await service.create({ userId: 'mentor', type: 'SYSTEM', title: 'حدث عام', message: 'إشعار المنصة', dedupeKey: 'ordinary:notice' });
    expect(emitToUser).toHaveBeenCalledOnce();
    expect(findFirst).not.toHaveBeenCalled();
  });
});
