import type {
  BootcampDiscordConfig,
  DiscordAccount,
  DiscordOAuthState,
  DiscordRoleAction,
  DiscordRoleGrant,
  DiscordSyncStatus,
} from '@prisma/client';

export const DISCORD_REPOSITORY = Symbol('DISCORD_REPOSITORY');

export interface DiscordProfileInput {
  discordUserId: string;
  username: string;
  globalName: string | null;
  avatarHash: string | null;
}

export interface BootcampDiscordConfigInput {
  enabled: boolean;
  guildId: string;
  roleId: string;
  liveChannelId: string;
}

export interface RoleGrantWrite {
  discordUserId: string;
  guildId: string;
  roleId: string;
  action: DiscordRoleAction;
  status: DiscordSyncStatus;
  attempts: number;
  lastErrorCode: string | null;
  lastErrorAt: Date | null;
  nextAttemptAt: Date | null;
  syncedAt: Date | null;
}

export type RoleGrantFailureRow = DiscordRoleGrant & {
  user: { fullName: string; email: string };
  course: { title: string };
};

/** يُرمى حين يُصادم الربط قيد التفرّد (حساب Discord مربوط بمستخدم آخر). */
export class DiscordAccountTakenError extends Error {
  constructor() {
    super('Discord account already linked to another ETRA account');
    this.name = 'DiscordAccountTakenError';
  }
}

export interface IDiscordRepository {
  // الحسابات
  findAccountByUserId(userId: string): Promise<DiscordAccount | null>;
  findAccountByDiscordId(discordUserId: string): Promise<DiscordAccount | null>;
  /** يرمي `DiscordAccountTakenError` عند تصادم `discordUserId`. */
  saveAccount(userId: string, profile: DiscordProfileInput): Promise<DiscordAccount>;
  deleteAccount(userId: string): Promise<void>;
  /** صفحة من المستخدمين الذين لهم ربط أو سجلّ أدوار — لمهمة المصالحة. */
  listSyncCandidates(afterUserId: string | null, limit: number): Promise<string[]>;

  // حالة OAuth
  createOAuthState(input: {
    stateHash: string;
    userId: string;
    courseId: string | null;
    expiresAt: Date;
  }): Promise<void>;
  /** استهلاك ذرّي: يعيد الصف مرّة واحدة فقط، وما دام لم ينتهِ. */
  consumeOAuthState(stateHash: string, now: Date): Promise<DiscordOAuthState | null>;
  deleteOAuthStatesBefore(cutoff: Date): Promise<number>;

  // إعداد المعسكر
  findConfig(courseId: string): Promise<BootcampDiscordConfig | null>;
  listEnabledConfigs(): Promise<BootcampDiscordConfig[]>;
  saveConfig(
    courseId: string,
    input: BootcampDiscordConfigInput,
    actorId: string,
  ): Promise<BootcampDiscordConfig>;
  findBootcamp(courseId: string): Promise<{ id: string; title: string } | null>;

  // الصلاحية — من شرط المنصة الواحد (`studentCourseEntitlementWhere`)
  entitledCourseIds(userId: string, courseIds: string[], now: Date): Promise<Set<string>>;
  linkedEntitledUserIds(courseId: string, now: Date): Promise<string[]>;

  // سجلّ الأدوار
  listRoleGrants(userId: string): Promise<DiscordRoleGrant[]>;
  saveRoleGrant(userId: string, courseId: string, data: RoleGrantWrite): Promise<DiscordRoleGrant>;
  listRoleGrantFailures(courseId: string | null, limit: number): Promise<RoleGrantFailureRow[]>;
  countRoleGrants(courseId: string): Promise<Record<DiscordSyncStatus, number>>;
  /** يجعل الفاشلة مستحقّة المحاولة الآن. يعيد المستخدمين المعنيين. */
  makeFailuresDue(courseId: string | null, now: Date): Promise<string[]>;
}
