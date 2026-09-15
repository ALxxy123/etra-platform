import type {
  BootcampDiscordConfig,
  DiscordAccount,
  DiscordOAuthState,
  DiscordRoleGrant,
  DiscordSyncStatus,
} from '@prisma/client';
import { DiscordApiError, type DiscordErrorKind, type DiscordGuildMember } from './discord-api.client';
import {
  DiscordAccountTakenError,
  type BootcampDiscordConfigInput,
  type DiscordProfileInput,
  type IDiscordRepository,
  type RoleGrantWrite,
} from './discord.repository';

/**
 * بدائل اختبار للمستودع وعميل Discord — تحاكي القيود (الفرادة، الاستهلاك
 * الذرّي) والسلوك (عضوية، أدوار، أعطال) بلا قاعدة ولا شبكة.
 */

export const GUILD = '1430471371871223904';
export const ROLE = '1549433883014201496';
export const CHANNEL = '1521161140611186758';
export const DISCORD_A = '1100000000000000001';
export const DISCORD_B = '1100000000000000002';

let seq = 0;
const id = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

export class InMemoryDiscordRepository implements IDiscordRepository {
  accounts: DiscordAccount[] = [];
  states: DiscordOAuthState[] = [];
  configs: BootcampDiscordConfig[] = [];
  grants: DiscordRoleGrant[] = [];
  /** `${userId}:${courseId}` لكل وصول صالح — بديل شرط الصلاحية. */
  entitlements = new Set<string>();
  bootcamps = new Map<string, string>();

  entitle(userId: string, courseId: string) {
    this.entitlements.add(`${userId}:${courseId}`);
  }

  revoke(userId: string, courseId: string) {
    this.entitlements.delete(`${userId}:${courseId}`);
  }

  addConfig(courseId: string, input: Partial<BootcampDiscordConfigInput> = {}) {
    const now = new Date();
    const config: BootcampDiscordConfig = {
      id: id(),
      courseId,
      enabled: true,
      guildId: GUILD,
      roleId: ROLE,
      liveChannelId: CHANNEL,
      updatedById: null,
      createdAt: now,
      updatedAt: now,
      ...input,
    };
    this.configs = [...this.configs.filter((row) => row.courseId !== courseId), config];
    this.bootcamps.set(courseId, `Bootcamp ${courseId}`);
    return config;
  }

  link(userId: string, discordUserId: string) {
    return this.saveAccount(userId, { discordUserId, username: `user-${discordUserId}`, globalName: null, avatarHash: null });
  }

  grantFor(userId: string, courseId: string) {
    return this.grants.find((row) => row.userId === userId && row.courseId === courseId) ?? null;
  }

  async findAccountByUserId(userId: string) {
    return this.accounts.find((row) => row.userId === userId) ?? null;
  }

  async findAccountByDiscordId(discordUserId: string) {
    return this.accounts.find((row) => row.discordUserId === discordUserId) ?? null;
  }

  async saveAccount(userId: string, profile: DiscordProfileInput) {
    const clash = this.accounts.find((row) => row.discordUserId === profile.discordUserId && row.userId !== userId);
    if (clash) throw new DiscordAccountTakenError();
    const now = new Date();
    const existing = this.accounts.find((row) => row.userId === userId);
    if (existing) {
      Object.assign(existing, profile, { connectedAt: now, updatedAt: now });
      return existing;
    }
    const account: DiscordAccount = { id: id(), userId, ...profile, connectedAt: now, updatedAt: now };
    this.accounts.push(account);
    return account;
  }

  async deleteAccount(userId: string) {
    this.accounts = this.accounts.filter((row) => row.userId !== userId);
  }

  async listSyncCandidates(afterUserId: string | null, limit: number) {
    const ids = new Set([
      ...this.accounts.map((row) => row.userId),
      ...this.grants.filter((row) => !(row.action === 'REVOKE' && row.status === 'SYNCED')).map((row) => row.userId),
    ]);
    return [...ids].sort().filter((userId) => !afterUserId || userId > afterUserId).slice(0, limit);
  }

  async createOAuthState(input: { stateHash: string; userId: string; courseId: string | null; expiresAt: Date }) {
    this.states.push({ id: id(), ...input, consumedAt: null, createdAt: new Date() });
  }

  async consumeOAuthState(stateHash: string, now: Date) {
    const row = this.states.find((state) => state.stateHash === stateHash);
    if (!row || row.consumedAt || row.expiresAt <= now) return null;
    row.consumedAt = now;
    return row;
  }

  async deleteOAuthStatesBefore(cutoff: Date) {
    const before = this.states.length;
    this.states = this.states.filter((row) => row.expiresAt >= cutoff);
    return before - this.states.length;
  }

  async findConfig(courseId: string) {
    return this.configs.find((row) => row.courseId === courseId) ?? null;
  }

  async listEnabledConfigs() {
    return this.configs.filter((row) => row.enabled);
  }

  async saveConfig(courseId: string, input: BootcampDiscordConfigInput, actorId: string) {
    const config = this.addConfig(courseId, input);
    config.updatedById = actorId;
    return config;
  }

  async findBootcamp(courseId: string) {
    const title = this.bootcamps.get(courseId);
    return title ? { id: courseId, title } : null;
  }

  async entitledCourseIds(userId: string, courseIds: string[]) {
    return new Set(courseIds.filter((courseId) => this.entitlements.has(`${userId}:${courseId}`)));
  }

  async linkedEntitledUserIds(courseId: string) {
    return this.accounts
      .map((row) => row.userId)
      .filter((userId) => this.entitlements.has(`${userId}:${courseId}`));
  }

  async listRoleGrants(userId: string) {
    return this.grants.filter((row) => row.userId === userId).map((row) => ({ ...row }));
  }

  async saveRoleGrant(userId: string, courseId: string, data: RoleGrantWrite) {
    const now = new Date();
    const existing = this.grants.find((row) => row.userId === userId && row.courseId === courseId);
    if (existing) {
      Object.assign(existing, data, { updatedAt: now });
      return existing;
    }
    const row: DiscordRoleGrant = { id: id(), userId, courseId, ...data, createdAt: now, updatedAt: now };
    this.grants.push(row);
    return row;
  }

  async listRoleGrantFailures(courseId: string | null) {
    return this.grants
      .filter((row) => row.status === 'FAILED' && (!courseId || row.courseId === courseId))
      .map((row) => ({ ...row, user: { fullName: 'طالب', email: 's@test' }, course: { title: 'معسكر' } }));
  }

  async countRoleGrants(courseId: string) {
    const counts: Record<DiscordSyncStatus, number> = { PENDING: 0, SYNCED: 0, FAILED: 0 };
    for (const row of this.grants) if (row.courseId === courseId && row.action === 'GRANT') counts[row.status] += 1;
    return counts;
  }

  async makeFailuresDue(courseId: string | null, now: Date) {
    const rows = this.grants.filter((row) => row.status === 'FAILED' && (!courseId || row.courseId === courseId));
    for (const row of rows) row.nextAttemptAt = now;
    return [...new Set(rows.map((row) => row.userId))];
  }
}

/**
 * Discord مُحاكى: أعضاء وأدوارهم، وعدّاد نداءات، وأعطال تُحقن لكل عملية.
 */
export class FakeDiscordApi {
  isBotConfigured = true;
  isOAuthConfigured = true;
  defaultGuildId: string | undefined = GUILD;
  redirectUri = 'https://etra.sa/api/integrations/discord/callback';
  /** `${guildId}:${userId}` ← أدوار العضو. */
  members = new Map<string, string[]>();
  failures = new Map<string, DiscordApiError>();
  calls: string[] = [];
  revoked: string[] = [];
  tokens = new Map<string, { id: string; username: string }>();

  fail(op: 'getGuildMember' | 'addMemberRole' | 'removeMemberRole' | 'addGuildMember' | 'exchangeCode', kind: DiscordErrorKind, retryAfterMs: number | null = null) {
    this.failures.set(op, new DiscordApiError(kind, op, kind === 'rate_limited' ? 429 : 500, null, retryAfterMs));
  }

  heal() {
    this.failures.clear();
  }

  private check(op: string) {
    this.calls.push(op);
    const error = this.failures.get(op);
    if (error) throw error;
  }

  joinMember(discordUserId: string, roles: string[] = [], guildId = GUILD) {
    this.members.set(`${guildId}:${discordUserId}`, [...roles]);
  }

  rolesOf(discordUserId: string, guildId = GUILD) {
    return this.members.get(`${guildId}:${discordUserId}`) ?? null;
  }

  authorizeUrl(state: string) {
    return `https://discord.com/oauth2/authorize?state=${state}`;
  }

  async exchangeCode(code: string) {
    this.check('exchangeCode');
    if (!this.tokens.has(`token-for-${code}`)) throw new DiscordApiError('bad_request', 'oauth2/token', 400);
    return `token-for-${code}`;
  }

  async revokeToken(token: string) {
    this.revoked.push(token);
  }

  async getCurrentUser(token: string) {
    const user = this.tokens.get(token);
    if (!user) throw new DiscordApiError('unauthorized', 'users/@me', 401);
    return { id: user.id, username: user.username, global_name: null, avatar: null };
  }

  async addGuildMember(guildId: string, discordUserId: string) {
    this.check('addGuildMember');
    const key = `${guildId}:${discordUserId}`;
    if (this.members.has(key)) return 'already_member' as const;
    this.members.set(key, []);
    return 'added' as const;
  }

  async getGuildMember(guildId: string, discordUserId: string): Promise<DiscordGuildMember | null> {
    this.check('getGuildMember');
    const roles = this.members.get(`${guildId}:${discordUserId}`);
    return roles ? { roles: [...roles] } : null;
  }

  async addMemberRole(guildId: string, discordUserId: string, roleId: string) {
    this.check('addMemberRole');
    const roles = this.members.get(`${guildId}:${discordUserId}`);
    if (!roles) throw new DiscordApiError('not_found', 'roles (add)', 404, 10007);
    if (!roles.includes(roleId)) roles.push(roleId);
  }

  async removeMemberRole(guildId: string, discordUserId: string, roleId: string) {
    this.check('removeMemberRole');
    const roles = this.members.get(`${guildId}:${discordUserId}`);
    if (!roles || !roles.includes(roleId)) return 'absent' as const;
    roles.splice(roles.indexOf(roleId), 1);
    return 'removed' as const;
  }
}
