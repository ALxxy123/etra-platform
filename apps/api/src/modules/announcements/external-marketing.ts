import { createHmac, timingSafeEqual } from "node:crypto";
import { BadRequestException } from "@nestjs/common";
import { externalAnnouncementRecipientsSchema } from "@etra/validators";

export type ExternalRecipient = { email: string; fullName: string };

export function externalRecipients(value: unknown): ExternalRecipient[] {
  const parsed = externalAnnouncementRecipientsSchema.safeParse(value ?? []);
  if (!parsed.success)
    throw new BadRequestException(
      "قائمة المستلمين غير صالحة أو تجاوزت ٢٬٠٠٠ مستلم",
    );
  return parsed.data;
}

function signature(payload: string, secret: string) {
  return createHmac("sha256", secret)
    .update("etra:external-marketing:v1:")
    .update(payload)
    .digest();
}

export function externalUnsubscribeToken(
  email: string,
  secret: string,
): string {
  const payload = Buffer.from(email).toString("base64url");
  return `${payload}.${signature(payload, secret).toString("base64url")}`;
}

export function verifyExternalUnsubscribeToken(
  token: string,
  secret: string,
): string {
  try {
    if (!token || token.length > 512) throw new Error();
    const [payload, signed, extra] = token.split(".");
    if (!payload || !signed || extra !== undefined) throw new Error();
    const actual = Buffer.from(signed, "base64url");
    const expected = signature(payload, secret);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
      throw new Error();
    const email = Buffer.from(payload, "base64url").toString("utf8");
    externalRecipients([{ email, fullName: "" }]);
    return email;
  } catch {
    throw new BadRequestException("رابط إيقاف البريد غير صالح");
  }
}
