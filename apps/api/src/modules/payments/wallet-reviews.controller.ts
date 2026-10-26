import { BadRequestException, Body, Controller, Get, Param, Post } from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Throttle } from "@nestjs/throttler";
import { PERMISSIONS } from "@etra/constants";
import type { AuthUser } from "@etra/types";
import { z } from "zod";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { Permissions } from "../../common/decorators/permissions.decorator";
import { WalletReviewsService } from "./wallet-reviews.service";

const reasonSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
const noteSchema = z.object({ note: z.string().trim().min(5).max(500) }).strict();
const uuid = (value: string) => {
  const parsed = z.uuid().safeParse(value);
  if (!parsed.success) throw new BadRequestException("INVALID_ID");
  return parsed.data;
};
function parse<T>(schema: z.ZodType<T>, body: unknown): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new BadRequestException("INVALID_REVIEW_INPUT");
  return parsed.data;
}

@ApiTags("student-wallet")
@ApiBearerAuth()
@Controller("student-wallet/admin")
export class WalletReviewsController {
  constructor(private readonly reviews: WalletReviewsService) {}

  @Get("holds")
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  holds() { return this.reviews.listHolds(); }

  /** Fresh provider read; records the verdict, moves no money. */
  @Post("holds/:holdId/refresh")
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  refresh(@Param("holdId") holdId: string) { return this.reviews.refreshHold(uuid(holdId)); }

  @Post("holds/:holdId/release-requests")
  @Permissions(PERMISSIONS.WALLET_REVIEW_REQUEST)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestRelease(@CurrentUser() user: AuthUser, @Param("holdId") holdId: string, @Body() body: unknown) {
    return this.reviews.requestHoldRelease(user, uuid(holdId), parse(reasonSchema, body).reason);
  }

  @Get("late-payments")
  @Permissions(PERMISSIONS.WALLET_DETAILS)
  latePayments() { return this.reviews.listLatePayments(); }

  @Post("late-payments/:paymentId/refund-requests")
  @Permissions(PERMISSIONS.WALLET_REVIEW_REQUEST)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  requestRefund(@CurrentUser() user: AuthUser, @Param("paymentId") paymentId: string, @Body() body: unknown) {
    return this.reviews.requestLatePaymentRefund(user, uuid(paymentId), parse(reasonSchema, body).reason);
  }

  @Post("reviews/:id/approve")
  @Permissions(PERMISSIONS.WALLET_REVIEW_APPROVE)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  approve(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.reviews.approve(user, uuid(id), parse(noteSchema, body).note);
  }

  @Post("reviews/:id/reject")
  @Permissions(PERMISSIONS.WALLET_REVIEW_APPROVE)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  reject(@CurrentUser() user: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    return this.reviews.reject(user, uuid(id), parse(noteSchema, body).note);
  }
}
