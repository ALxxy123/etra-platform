import type { Prisma } from "@prisma/client";

export function isGiftViaInvite(metadata: unknown): boolean {
  return (metadata as { giftViaInvite?: unknown } | null)?.giftViaInvite === true;
}

export const GIFT_VIA_INVITE = {
  metadata: { path: ["giftViaInvite"], equals: true },
} satisfies Prisma.PaymentWhereInput;

export const ADMIN_SEAT_ORDER = {
  select: {
    courseId: true,
    courseTitle: true,
    giftRecipientEmail: true,
    invites: {
      where: { claimedAt: { not: null } },
      orderBy: { claimedAt: "desc" },
      take: 1,
      select: { email: true },
    },
  },
} as const satisfies Prisma.BootcampSeatOrderDefaultArgs;

type SeatOrder = Prisma.BootcampSeatOrderGetPayload<typeof ADMIN_SEAT_ORDER>;

export function adminSeatOrder(order: SeatOrder | null, metadata: unknown) {
  if (!order) return null;
  const { courseId, courseTitle, giftRecipientEmail, invites } = order;
  const viaInvite = isGiftViaInvite(metadata);
  return {
    courseId,
    courseTitle,
    isGift: giftRecipientEmail !== null || viaInvite,
    giftRecipientEmail: giftRecipientEmail ?? (viaInvite ? invites[0]?.email ?? null : null),
  };
}
