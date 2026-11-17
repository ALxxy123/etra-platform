ALTER TABLE "bootcamp_seat_orders"
  ADD COLUMN "giftRecipientId" UUID,
  ADD COLUMN "giftRecipientEmail" VARCHAR(254),
  ADD COLUMN "giftMessage" VARCHAR(280),
  ADD CONSTRAINT "bootcamp_seat_orders_direct_gift_check" CHECK (
    ("giftRecipientId" IS NULL AND "giftRecipientEmail" IS NULL AND "giftMessage" IS NULL)
    OR ("giftRecipientId" IS NOT NULL AND "giftRecipientEmail" IS NOT NULL AND "quantity" = 1)
  );
