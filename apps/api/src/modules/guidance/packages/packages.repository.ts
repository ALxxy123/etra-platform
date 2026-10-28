import type {
  CreateGuidancePackageInput,
  GuidanceDomainPrice,
  GuidanceTrackOffer,
  GuidanceTrackFamily,
  GuidanceEnrollmentStatus,
  GuidancePackageTier,
  GuidancePackageVersionContent,
  UpdateGuidancePackageInput,
} from '@etra/validators';

export const GUIDANCE_PACKAGES_REPOSITORY = Symbol('GUIDANCE_PACKAGES_REPOSITORY');

export type PackageVersionStatus = 'DRAFT' | 'PUBLISHED' | 'RETIRED';

export interface PackageVersionRecord {
  id: string;
  packageId: string;
  version: number;
  status: PackageVersionStatus;
  price: number;
  domainPrices: GuidanceDomainPrice[];
  currency: string;
  durationWeeks: number;
  billingModel?: 'LEGACY_FIXED_TERM' | 'MONTHLY';
  creditRolloverPolicy?: string | null;
  perTrackPrices?: { trackId: string; price: number }[];
  perTrackOffers?: GuidanceTrackOffer[];
  summary: string;
  outcome: string;
  entitlements: unknown;
  publishedAt: Date | null;
  createdAt: Date;
}

export interface PackageRecord {
  id: string;
  slug: string;
  name: string;
  tier: GuidancePackageTier;
  description: string | null;
  sortOrder: number;
  archivedAt: Date | null;
  versions: PackageVersionRecord[];
}

export interface TrackSeats {
  id: string;
  slug: string;
  title: string;
  family: GuidanceTrackFamily;
  capacity: number | null;
  /** مدفوعة حيّة + محجوزة للدفع لم تنتهِ مهلتها. */
  used: number;
  waiting: number;
}

export interface CheckoutOpened {
  enrollmentId: string;
  packageId: string;
  packageName: string;
  packageVersionId: string;
  price: number;
  trackTitle: string;
}

export type OpenCheckoutResult =
  | { ok: true; checkout: CheckoutOpened }
  | {
      ok: false;
      reason: 'PACKAGE_UNAVAILABLE' | 'TRACK_UNAVAILABLE' | 'ALREADY_ENROLLED' | 'TRACK_FULL' | 'DUPLICATE' | 'LAB_POLICY_REQUIRED';
    };

export interface MyEnrollment {
  accessOrigin: string;
  id: string;
  status: GuidanceEnrollmentStatus;
  createdAt: Date;
  paidAt: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  holdExpiresAt: Date | null;
  cancelReason: string | null;
  track: { id: string; slug: string; title: string };
  package: { id: string; name: string; tier: GuidancePackageTier };
  /** المستحق لحظة الشراء (سعر المجال)، وللاشتراكات الأقدم سعر إصدارها. */
  price: number;
  durationWeeks: number;
  billingModel?: 'LEGACY_FIXED_TERM' | 'MONTHLY';
  creditRolloverPolicy?: string | null;
  perTrackPrices?: { trackId: string; price: number }[];
  entitlementSnapshot: unknown;
  balances: { key: string; granted: number; reserved: number; consumed: number }[];
  payment: { paymentId: string; status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED' } | null;
  /** المرشد المعيَّن الآن، إن وُجد. */
  mentor: { fullName: string } | null;
}

export interface WaitlistEntry {
  id: string;
  status: 'WAITING' | 'NOTIFIED' | 'CANCELLED' | 'CONVERTED';
  createdAt: Date;
  notifiedAt: Date | null;
  track: { id: string; slug: string; title: string };
  packageId: string | null;
}

export interface AdminEnrollmentRow {
  accessOrigin: string;
  id: string;
  status: GuidanceEnrollmentStatus;
  createdAt: Date;
  paidAt: Date | null;
  student: { id: string; fullName: string; email: string };
  track: { title: string };
  package: { name: string; tier: GuidancePackageTier };
  price: number;
}

export interface GuidancePackagesRepository {
  // ── الكتالوج (الأدمن) ──
  listPackages(): Promise<PackageRecord[]>;
  findPackage(id: string): Promise<PackageRecord | null>;
  createPackage(input: CreateGuidancePackageInput): Promise<PackageRecord | 'SLUG_TAKEN'>;
  updatePackage(id: string, input: UpdateGuidancePackageInput): Promise<PackageRecord | null>;
  archivePackage(id: string): Promise<boolean>;
  findVersion(id: string): Promise<PackageVersionRecord | null>;
  /** مسودة جديدة تنسخ آخر إصدار، أو قيماً أولية. */
  createDraft(packageId: string, actorId: string, initial: GuidancePackageVersionContent): Promise<PackageVersionRecord | 'DRAFT_EXISTS'>;
  updateDraft(id: string, content: GuidancePackageVersionContent): Promise<'ok' | 'not_draft'>;
  /** ينشر المسودة ويُقاعد المنشور السابق في معاملة واحدة. */
  publish(id: string, actorId: string): Promise<'ok' | 'not_draft' | 'conflict'>;
  audit(entry: { actorId: string; action: string; entityType: string; entityId: string; reason?: string; metadata?: object }): Promise<void>;

  // ── البيع ──
  listOnSale(): Promise<(Omit<PackageRecord, 'versions'> & { version: PackageVersionRecord })[]>;
  trackSeats(now: Date): Promise<TrackSeats[]>;
  openCheckout(input: {
    userId: string;
    trackId: string;
    packageId: string;
    checkoutKey: string;
    labPolicyVersion?: string;
    holdUntil: Date;
    now: Date;
  }): Promise<OpenCheckoutResult>;
  linkPayment(input: { enrollmentId: string; paymentId: string; amount: number }): Promise<void>;
  /** الدفعة لم تُفتح — يُحرَّر المقعد فوراً. */
  abandonCheckout(enrollmentId: string, reason: string): Promise<void>;
  findByCheckoutKey(userId: string, checkoutKey: string): Promise<{ enrollmentId: string; paymentId: string | null } | null>;
  listMine(userId: string): Promise<MyEnrollment[]>;

  // ── الانتظار والسعة ──
  joinWaitlist(input: { userId: string; trackId: string; packageId?: string }): Promise<WaitlistEntry | 'ALREADY_WAITING' | 'TRACK_UNAVAILABLE'>;
  myWaitlist(userId: string): Promise<WaitlistEntry[]>;
  cancelWaitlist(userId: string, id: string): Promise<boolean>;
  setCapacity(trackId: string, capacity: number | null): Promise<boolean>;
  /** يعلّم المنتظرين «أُبلغوا» ويعيد من أُبلغ. */
  markWaitlistNotified(trackId: string, limit: number): Promise<{ userId: string; trackTitle: string }[]>;
  listEnrollments(status?: GuidanceEnrollmentStatus): Promise<AdminEnrollmentRow[]>;
}
