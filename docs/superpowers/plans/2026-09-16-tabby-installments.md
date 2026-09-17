# Tabby Installments Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add "ادفع لاحقًا مع تابي" (Tabby Pay-in-4) beside StreamPay for course/bootcamp purchases, passing Tabby's QA checklist.

**Architecture:** Payments become multi-gateway: the existing `PAYMENT_PROVIDER` stays the primary (card) gateway and a `PaymentGatewayRegistry` resolves the gateway per payment (`payment.provider`). A new `TabbyProvider` implements `IPaymentProvider` plus optional `capture`/`fetchPayment`/`prescore`. All confirmations (webhook, return-page sync, cron) funnel into one `PaymentsService.reconcileFromGateway` under `paymentLock`, which captures `authorized` payments and then runs the unchanged settlement pipeline. The web shows Tabby with custom snippets (Tabby's approved copy + hosted pop-up) because Tabby's JS snippets need `style-src 'unsafe-inline'`.

**Tech Stack:** NestJS 11 + Prisma 7 (Postgres), zod/nestjs-zod, vitest, Next.js static export (React, react-router prototype), Playwright.

**Spec:** `docs/superpowers/specs/2026-09-16-tabby-installments-design.md`

## Global Constraints

- Tabby base URL: `https://api.tabby.sa` (KSA). Checkout/payments on `/api/v2/...`, webhooks on `/api/v1/webhooks` with `X-Merchant-Code`.
- Amounts are decimal strings with 2 decimals (`"340.00"`); `payment.amount = Σ(unit_price×qty − item.discount) − order.discount_amount`.
- Idempotency keys: capture `capture-{etraPaymentId}`, refund `refund-{etraPaymentId}`.
- `lang: "ar"`; currency `SAR`.
- Approved copy (verbatim): method name `ادفع لاحقًا مع تابي`; description `4 دفعات بقيمة XX.XX شهريًا أو حتى 12 شهرًا. اعرف المزيد` with `XX.XX = total × 1.015 / 4`; rejection messages:
  - `not_available`: `نأسف، تابي غير قادرة على الموافقة على هذه العملية. الرجاء استخدام طريقة دفع أخرى.`
  - `order_amount_too_high`: `قيمة الطلب تفوق الحد الأقصى المسموح به حاليًا مع تابي. يُرجى تخفيض قيمة السلة أو استخدام وسيلة دفع أخرى.`
  - `order_amount_too_low`: `قيمة الطلب أقل من الحد الأدنى المطلوب لاستخدام خدمة تابي. يُرجى زيادة قيمة الطلب أو استخدام وسيلة دفع أخرى.`
  - cancel: `لقد ألغيت الدفعة. فضلاً حاول مجددًا أو اختر طريقة دفع أخرى.`
- Secret key never reaches the browser; only `TABBY_PUBLIC_KEY` + merchant code via `GET /payments/methods`.
- Never send placeholders for buyer data; omit optional fields instead. The only fixed value is `DIGITAL_DELIVERY_ADDRESS`.
- Concurrent sessions share this tree: `git add <paths>` only; never `add -A`, `commit -a`, `prisma format`.
- Version: `1.15.1 → 1.16.0` in root and `apps/web/package.json`; `apps/api/package.json` to `1.16.0`.
- Code comments in Arabic, matching surrounding style.

## File Map

**API (create)**
- `apps/api/prisma/migrations/20260916120000_tabby_provider/migration.sql` — enum value.
- `apps/api/src/modules/payments/providers/gateway-errors.ts` — `GatewayDeclinedError`.
- `apps/api/src/modules/payments/providers/tabby/tabby.messages.ts` — approved Arabic copy + phone normalizer.
- `apps/api/src/modules/payments/providers/tabby/tabby.payload.ts` — pure payload builders + status mapping.
- `apps/api/src/modules/payments/providers/tabby/tabby.provider.ts` — HTTP provider.
- `apps/api/src/modules/payments/providers/tabby/tabby.payload.spec.ts`, `tabby.provider.spec.ts`.
- `apps/api/src/modules/payments/payment-gateway.registry.ts` (+ `.spec.ts`).
- `apps/api/src/modules/payments/tabby-checkout.service.ts` (+ `.spec.ts`) — buyer context, eligibility, phone capture.
- `apps/api/src/modules/payments/payments.tabby.spec.ts` — reconcile/capture/refund/webhook behaviour.
- `scripts/tabby-webhook.mjs` — register/list webhooks.

**API (modify)**
- `apps/api/prisma/schema.prisma` — `TABBY` in `PaymentProvider`.
- `apps/api/src/config/env.validation.ts` (+ spec) — `TABBY_*`.
- `apps/api/src/config/security-headers.ts` (+ spec) — `frame-src https://checkout.tabby.sa`.
- `apps/api/src/modules/payments/providers/payment-provider.interface.ts` — extensions.
- `apps/api/src/modules/payments/payments.service.ts` — method selection, reconcile, per-payment gateway.
- `apps/api/src/modules/payments/payments.controller.ts` (+ spec) — new routes.
- `apps/api/src/modules/payments/payments.module.ts` — wiring.
- `apps/api/src/modules/payments/dto/payment.dto.ts`, `packages/validators/src/payment.schema.ts` — `method`, `phone`.
- `apps/api/src/common/startup-report.service.ts` — Tabby line.
- `apps/api/.env.example`, `apps/api/.env.production.example`, `README.md`, `RUN.md`.

**Web (create)**
- `apps/web/public/brand/tabby-badge.svg`
- `apps/web/prototype/lib/tabby.ts` (+ `tabby.spec.ts`) — methods hook, monthly amount, popup URL, messages.
- `apps/web/prototype/components/TabbyPromo/TabbyPromo.tsx` + `.css` — custom snippet + pop-up modal.
- `apps/web/prototype/components/PaymentMethodPicker/PaymentMethodPicker.tsx` + `.css` — card/Tabby radio, phone, eligibility.
- `apps/web/e2e/tabby.e2e.ts`

**Web (modify)**
- `apps/web/prototype/pages/publicScreens.tsx` (cart), `apps/web/prototype/pages/bootcampScreens.tsx` (product page), `apps/web/app/payment/callback/PaymentCallbackClient.tsx`, `apps/web/prototype/pages/financePortal.tsx` (label).

---

### Task 1: Schema, env, CSP groundwork

**Files:**
- Modify: `apps/api/prisma/schema.prisma` (enum `PaymentProvider`)
- Create: `apps/api/prisma/migrations/20260916120000_tabby_provider/migration.sql`
- Modify: `apps/api/src/config/env.validation.ts`, `apps/api/src/config/env.validation.spec.ts`
- Modify: `apps/api/src/config/security-headers.ts`, `apps/api/src/config/security-headers.spec.ts`

**Interfaces:**
- Produces: Prisma `PaymentProvider.TABBY`; env keys `TABBY_SECRET_KEY`, `TABBY_PUBLIC_KEY`, `TABBY_MERCHANT_CODE` (default `ETRA`), `TABBY_WEBHOOK_SECRET`, `TABBY_API_BASE` (default `https://api.tabby.sa`).

- [ ] **Step 1: Failing tests**

`env.validation.spec.ts` additions:
```ts
it('production: a partial Tabby config refuses to boot', () => {
  expect(() => validateEnv({ ...prodBase, TABBY_SECRET_KEY: 'sk_test_x' })).toThrow(/TABBY_PUBLIC_KEY/);
});
it('production: Tabby fully absent is fine', () => {
  expect(validateEnv(prodBase).TABBY_SECRET_KEY).toBeUndefined();
});
it('Tabby defaults: KSA base and ETRA merchant code', () => {
  const env = validateEnv({ ...devBase });
  expect(env.TABBY_API_BASE).toBe('https://api.tabby.sa');
  expect(env.TABBY_MERCHANT_CODE).toBe('ETRA');
});
```
(`prodBase`/`devBase` = whatever minimal objects the existing spec already builds; reuse them.)

`security-headers.spec.ts` addition:
```ts
it('يسمح بإطار نافذة «اعرف المزيد» من تابي دون أي سكربت خارجي منها', () => {
  const d = buildHtmlDirectives({} as NodeJS.ProcessEnv, []);
  expect(d['frame-src']).toContain('https://checkout.tabby.sa');
  expect(d['script-src'].some((s) => s.includes('tabby'))).toBe(false);
  expect(d['style-src']).not.toContain("'unsafe-inline'");
});
```
(Match `buildHtmlDirectives`' real signature when writing.)

- [ ] **Step 2:** `npx vitest run apps/api/src/config` → new tests FAIL.
- [ ] **Step 3: Implement**
  - schema: add `/// تقسيط تابي — معرّف دفعتها في moyasarPaymentId. \n TABBY` to enum.
  - migration.sql: `ALTER TYPE "PaymentProvider" ADD VALUE IF NOT EXISTS 'TABBY';` with an Arabic header comment.
  - env schema: the five keys (`TABBY_API_BASE: z.string().url().default('https://api.tabby.sa')`, `TABBY_MERCHANT_CODE: z.string().default('ETRA')`), and in the production block: if any of `TABBY_SECRET_KEY`/`TABBY_PUBLIC_KEY` set, require all of `TABBY_SECRET_KEY, TABBY_PUBLIC_KEY, TABBY_WEBHOOK_SECRET`.
  - security-headers: add `'https://checkout.tabby.sa'` to the fixed `frame` list with a comment on why (custom snippet pop-up; JS snippets rejected for CSP).
- [ ] **Step 4:** tests PASS; `pnpm --filter @etra/api db:generate` succeeds.
- [ ] **Step 5: Commit** `feat(payments): Tabby provider enum, env and CSP frame source`.

### Task 2: Gateway contract + pure Tabby payload module

**Files:**
- Modify: `apps/api/src/modules/payments/providers/payment-provider.interface.ts`
- Create: `providers/gateway-errors.ts`, `providers/tabby/tabby.messages.ts`, `providers/tabby/tabby.payload.ts`, `providers/tabby/tabby.payload.spec.ts`

**Interfaces (Produces):**
```ts
// payment-provider.interface.ts
export type PaymentProviderName = 'MOYASAR' | 'MOCK' | 'STREAMPAY' | 'TABBY';
export interface PaymentBuyer {
  userId: string; name: string; email: string; phone: string;
  registeredSince: Date; emailVerified: boolean; socialConnected: boolean;
  history: PaymentHistoryEntry[];      // newest first, current excluded, ≤10
}
export interface PaymentHistoryEntry {
  purchasedAt: Date; amount: number;
  status: 'PENDING' | 'PAID' | 'FAILED' | 'REFUNDED';
  provider: string; title: string;
}
export interface CreatePaymentParams { /* existing */ buyer?: PaymentBuyer;
  lineItem?: { title: string; listPrice: number; discount: number; productUrl?: string; imageUrl?: string };
  /** نوع العودة يُلحق بالرابط: success/cancel/failure */ }
// VerifiedWebhook.status adds 'authorized'
export interface CaptureParams { providerPaymentId: string; amount: number; referenceId: string }
export interface PrescoreParams { amount: number; buyer: Pick<PaymentBuyer,'email'|'phone'|'name'> & Partial<PaymentBuyer> }
export type PrescoreResult = { available: true } | { available: false; reason: TabbyRejectionReason };
export interface IPaymentProvider { /* existing */
  capture?(p: CaptureParams): Promise<void>;
  fetchPayment?(providerPaymentId: string): Promise<VerifiedWebhook>;
}
// gateway-errors.ts
export class GatewayDeclinedError extends Error { constructor(readonly reason: string, readonly customerMessage: string) }
// tabby.messages.ts
export type TabbyRejectionReason = 'not_available' | 'order_amount_too_high' | 'order_amount_too_low';
export const TABBY_REJECTION_MESSAGES: Record<TabbyRejectionReason, string>;
export function tabbyRejectionMessage(reason: string | null | undefined): string; // unknown → not_available
export function normalizeSaudiMobile(input: string | null | undefined): string | null; // → '+9665XXXXXXXX' | null
// tabby.payload.ts
export const DIGITAL_DELIVERY_ADDRESS: { city: string; address: string; zip: string };
export function money(n: number): string;                       // 2 decimals
export function buildSessionPayload(input: SessionInput): TabbySessionRequest;
export function buildPrescorePayload(input: PrescoreInput): TabbySessionRequest;
export function mapTabbyPayment(p: TabbyPayment): VerifiedWebhook;
export interface TabbyPayment { id: string; status: string; amount: string; order?: { reference_id?: string | null };
  captures?: Array<{ amount: string; created_at?: string }>; refunds?: Array<{ amount: string; created_at?: string }>; meta?: { order_id?: string | null; customer?: string | null } | null }
```

- [ ] **Step 1: Failing tests** in `tabby.payload.spec.ts`:
  - `money(340)` → `"340.00"`, `money(0.1+0.2)` → `"0.30"`.
  - `normalizeSaudiMobile('0501234567')`, `'501234567'`, `'966501234567'`, `'+966 50 123 4567'` → `'+966501234567'`; `'0123'`, `''`, `null`, `'+971501234567'` → `null`.
  - `buildSessionPayload`: amount string equals `money(listPrice − discount)`; `order.items[0].unit_price === money(listPrice)`; `order.discount_amount === money(discount)`; `order.reference_id === meta.order_id === paymentId`; `meta.customer === userId`; `lang === 'ar'`; `merchant_urls.success` contains `outcome=success` and the paymentId, same for cancel/failure; `shipping_address` equals `DIGITAL_DELIVERY_ADDRESS`; `buyer_history.registered_since` is ISO of `registeredSince`; `loyalty_level` equals count of PAID history entries; `order_history` maps PAID→`complete`, REFUNDED→`refunded`, FAILED→`canceled`, PENDING→`new`; `payment_method: 'card'` only for STREAMPAY/MOYASAR entries and **absent** otherwise; `order_history` capped at 10; `attachment.body.payment_history_simple.paid_before_flag` true iff any PAID, dates as `YYYY-MM-DD`; no key has value `''`.
  - Invariant test over random list/discounts: `Number(amount) === Number(unit_price) − Number(order.discount_amount)` to the fils.
  - `buildPrescorePayload`: contains amount/currency/buyer(email, phone, name)/merchant_code/lang, **no** `merchant_urls`.
  - `mapTabbyPayment`: `AUTHORIZED` + no captures → `authorized`; `AUTHORIZED` + captures → `pending` (capture in flight, a later `closed` settles it); `CLOSED` + captured>0 + refunds sum ≥ captured → `refunded`; `CLOSED` + captured>0 → `paid`, amount = captured sum; `CLOSED` + no captures → `failed`; `REJECTED`/`EXPIRED` → `failed`; `CREATED` → `pending`; lowercase statuses accepted; `metadata.paymentId` from `order.reference_id` (fallback `meta.order_id`); `providerPaymentId = id`; `eventType = 'TABBY_' + STATUS`. Arrays shuffled produce identical results (sums, not positions).
- [ ] **Step 2:** run → FAIL (module missing).
- [ ] **Step 3: Implement** the modules exactly per the interfaces; `buildSessionPayload` omits `productUrl`/`imageUrl` when undefined, and uses `payment.description` = line title.
- [ ] **Step 4:** tests PASS; `pnpm --filter @etra/api typecheck` PASS (StreamPay/Moyasar/Mock unaffected: new members optional).
- [ ] **Step 5: Commit** `feat(payments): Tabby payload builder and gateway contract extensions`.

### Task 3: TabbyProvider (HTTP)

**Files:** Create `providers/tabby/tabby.provider.ts`, `providers/tabby/tabby.provider.spec.ts`

**Interfaces:**
- Consumes: Task 2 builders; `ConfigService`.
- Produces:
```ts
@Injectable() export class TabbyProvider implements IPaymentProvider {
  readonly name = 'TABBY'; readonly minAmount = 1;
  get isConfigured(): boolean;               // secret + public key present
  get publicConfig(): { publicKey: string; merchantCode: string } | null;
  createPayment(p: CreatePaymentParams): Promise<CreatePaymentResult>; // throws GatewayDeclinedError
  prescore(p: PrescoreParams): Promise<PrescoreResult>;                // fail-safe → available:true
  verifyWebhook(rawBody: string, signature?: string): Promise<VerifiedWebhook>;
  fetchPayment(id: string): Promise<VerifiedWebhook>;
  capture(p: CaptureParams): Promise<void>;
  refund(p: RefundParams): Promise<RefundResult>;
}
```

- [ ] **Step 1: Failing tests** (stub `globalThis.fetch` with `vi.fn`; config via a map):
  - `createPayment` POSTs `${base}/api/v2/checkout` with `Authorization: Bearer sk…`; `status:'created'` + `web_url` → `{ providerPaymentId: payment.id, paymentUrl: web_url }`.
  - `status:'rejected'` with `rejection_reason:'order_amount_too_low'` → throws `GatewayDeclinedError` whose `customerMessage` is the approved too-low copy; missing `web_url` with `created` → `GatewayDeclinedError('not_available')`.
  - HTTP 400/500 → throws plain `Error` (not declined); error body not leaked into message.
  - `createPayment` without `buyer` or `lineItem` → throws.
  - `prescore`: `created` → `{available:true}`; `rejected` → reason; fetch reject / 500 / timeout (AbortSignal) → `{available:true}`.
  - `verifyWebhook`: no `TABBY_WEBHOOK_SECRET` → `UnauthorizedException`; wrong/missing header → `UnauthorizedException`; right header → GETs `/api/v2/payments/{body.id}` and returns `mapTabbyPayment(apiPayment)` (webhook body status ignored: body says `closed`, API says `AUTHORIZED` → `authorized`); body without `id` → `BadRequestException`.
  - `capture` POSTs `/api/v2/payments/{id}/captures` `{amount:'340.00', reference_id}`; 400 with `errorType` → throws.
  - `refund` POSTs `/api/v2/payments/{id}/refunds` `{amount, reference_id:'refund-'+…, reason}` using `RefundParams.providerPaymentId`; returns `{providerRefundId}` from the newest refund by `created_at`.
  - Not configured → `createPayment` throws `Error('Tabby غير مهيّأ')`, `publicConfig === null`.
- [ ] **Step 2:** FAIL. **Step 3:** implement (single private `request<T>(method, path, body?, {timeoutMs})` with 15s default, 5s for prescore; header compare with `timingSafeEqual` on equal-length buffers; `refund` reference id = `refund-${params.referenceId ?? params.providerPaymentId}` — add optional `referenceId?: string` to `RefundParams`).
- [ ] **Step 4:** PASS. **Step 5: Commit** `feat(payments): TabbyProvider`.

### Task 4: Gateway registry, buyer context, service reconciliation

**Files:**
- Create: `payment-gateway.registry.ts` (+spec), `tabby-checkout.service.ts` (+spec), `payments.tabby.spec.ts`
- Modify: `payments.service.ts`, `payments.module.ts`, `packages/validators/src/payment.schema.ts`

**Interfaces:**
```ts
// payment-gateway.registry.ts
@Injectable() export class PaymentGatewayRegistry {
  constructor(@Inject(PAYMENT_PROVIDER) primary: IPaymentProvider, tabby: TabbyProvider)
  get primary(): IPaymentProvider;
  tabbyEnabled(): boolean;
  forMethod(method: 'card' | 'tabby'): IPaymentProvider;   // tabby disabled → BadRequestException('التقسيط غير متاح حالياً')
  forProvider(name: string): IPaymentProvider | null;      // primary by its name, TABBY if configured
}
// tabby-checkout.service.ts
@Injectable() export class TabbyCheckoutService {
  buyerFor(userId: string, excludePaymentId: string | null, phoneInput?: string): Promise<PaymentBuyer>; // throws BadRequest('أدخل رقم جوال سعودي صالح لإتمام التقسيط') if no valid phone; persists normalized phone if user had none
  contactFor(userId: string, phoneInput?: string): Promise<{ name: string; email: string; phone: string | null }>; // no writes
}
export type TabbyEligibility =
  | { available: true; needsPhone: false }
  | { available: false; needsPhone: true }
  | { available: false; needsPhone: false; reason: TabbyRejectionReason; message: string };
// validators
createCoursePaymentSchema gains: method: z.enum(['card','tabby']).optional(), phone: z.string().trim().regex(/^(\+?966|0)?5\d{8}$/, 'رقم جوال سعودي غير صالح').optional()
// payments.service.ts (new/changed public API)
createCoursePayment(userId, input)  // input.method === 'tabby' → registry.forMethod('tabby'), buyer + lineItem passed
handleWebhook(rawBody, signature?, gateway?: 'TABBY')   // TABBY: unknown payment → NotFoundException (404 → Tabby retries)
syncMine(userId: string, paymentId: string): Promise<{ id; status; courseId }>
reconcileTabbyPending(): Promise<void>                  // @Cron every 2 minutes
```
Constructor gains two trailing optional params: `gateways?: PaymentGatewayRegistry`, `tabbyCheckout?: TabbyCheckoutService` (existing specs keep compiling).

- [ ] **Step 1: Failing tests**
  - registry spec: primary returned for `card`; `forMethod('tabby')` throws when not configured; `forProvider('TABBY')` returns tabby only when configured; `forProvider('OFFLINE')` → null.
  - tabby-checkout spec (prisma mock): phone from user used when valid; invalid/absent + input → normalized and `user.update` called only when user had no phone; absent both → BadRequest; history excludes current payment, newest first, ≤10, titles from course; `contactFor(userId, phone?)` returns `null` phone without persisting (used by eligibility). `TabbyCheckoutService` is data-only; eligibility lives in `PaymentsService.tabbyEligibility` (tested in `payments.tabby.spec.ts`: no phone → `needsPhone`; amount = `quote().total`; rejection → approved message; prescore error → available).
  - `payments.tabby.spec.ts` (build service like `payments.service.spec.ts` with a fake registry whose tabby provider has `capture`/`fetchPayment` mocks):
    1. `createCoursePayment({method:'tabby'})` → payment row `provider:'TABBY'`, provider called with `buyer`, `lineItem{listPrice, discount}`, callbackUrl containing `gateway=tabby`; stores `moyasarPaymentId`.
    2. `GatewayDeclinedError` → payment `FAILED`, throws `UnprocessableEntityException` with the customer message, `logger.error` NOT called.
    3. webhook `authorized` with matching amount → `capture({providerPaymentId, amount, referenceId:'capture-'+id})` then status PAID + enrollment.
    4. `authorized` with amount mismatch → no capture, admins notified, stays PENDING.
    5. capture throws → stays PENDING, no enrollment, error rethrown (webhook 5xx → Tabby retries).
    6. `paid` for already PAID payment → no second capture/enrollment (idempotent).
    7. late `authorized` after PAID → ignored (no capture).
    8. `failed` on PENDING → FAILED; `failed` on PAID → unchanged.
    9. Tabby webhook for unknown payment → `NotFoundException`; StreamPay path unchanged (still 200 + admin notice).
    10. `refundByAdmin` on a TABBY payment calls **tabby.refund** not primary, with `referenceId: payment.id`.
    11. `syncMine` for other user's payment → NotFound; for PENDING TABBY → calls `fetchPayment` then reconciles; for STREAMPAY → returns status without gateway call.
    12. `reconcileTabbyPending` queries PENDING TABBY payments created in the last 24h (≥ 1 min old), calls reconcile per payment, one failure doesn't stop others.
    13. existing `method` absent → primary gateway used (regression).
- [ ] **Step 2:** FAIL.
- [ ] **Step 3: Implement**
  - `openGateway(payment, params, provider)` — catch `GatewayDeclinedError` first: mark FAILED, `logger.log`, throw `UnprocessableEntityException(err.customerMessage)`.
  - `providerFor(payment)`: `gateways?.forProvider(payment.provider) ?? (payment.provider === this.provider.name ? this.provider : null)`; refund throws `BadRequestException('بوابة هذه الدفعة غير مهيّأة')` when null.
  - `reconcileFromGateway(payment, verified, provider)` = current `handleVerifiedPayment` + new branch before the pending guard:
    ```ts
    if (verified.status === 'authorized') {
      if (payment.status !== 'PENDING') return;                 // الحالات للأمام فقط
      if (!this.amountMatches(payment, verified)) return;       // shared with 'paid' branch (extract existing block)
      if (!provider.capture) throw new Error(`${provider.name} لا يدعم التحصيل`);
      await provider.capture({ providerPaymentId: payment.moyasarPaymentId ?? verified.providerPaymentId, amount: Number(payment.amount), referenceId: `capture-${payment.id}` });
      await this.settlePaymentLocked(payment, true);
      return;
    }
    ```
    `moyasarPaymentId` is backfilled from `verified.providerPaymentId` when null (webhook raced the session write).
  - `handleWebhook(raw, sig, gateway)`: provider = gateway ? registry.forProvider(gateway) : this.provider (null → `NotFoundException`); orphan + TABBY → `NotFoundException`.
  - `syncMine` and `reconcileTabbyPending` use `provider.fetchPayment` then `paymentLock.run(... reconcileFromGateway)`.
  - `createCoursePayment`: `const gateway = input.method === 'tabby' ? this.gateways!.forMethod('tabby') : this.provider;` use `gateway.name` for `provider` + metadata; for tabby add `buyer: await this.tabbyCheckout!.buyerFor(userId, payment.id, input.phone)` **before** creating the row (buyerFor takes `excludePaymentId: null` then), `lineItem` from breakdown (`listPrice`, `studentDiscount + couponDiscount`), `productUrl: ${WEB_ORIGIN}/bootcamps/${course.slug}`; callbackUrl gets `&gateway=tabby`.
  - `tabbyEligibility(userId, input)` in `PaymentsService` (quote → buyer (no persist) → prescore).
  - module: provide `TabbyProvider`, `PaymentGatewayRegistry`, `TabbyCheckoutService`.
- [ ] **Step 4:** `npx vitest run apps/api/src/modules/payments` PASS (old 48 + new); typecheck PASS.
- [ ] **Step 5: Commit** `feat(payments): multi-gateway reconciliation with Tabby capture`.

### Task 5: HTTP surface

**Files:** Modify `payments.controller.ts`, `payments.controller.spec.ts`, `dto/payment.dto.ts`, `common/startup-report.service.ts` (+spec)

**Interfaces (Produces):**
- `GET /payments/methods` (`@Public`) → `{ tabby: { enabled: boolean; publicKey: string | null; merchantCode: string | null } }`
- `POST /payments/tabby/eligibility` body `TabbyEligibilityDto { courseId: uuid; couponCode?; phone? }`, throttle 10/min → `TabbyEligibility`
- `POST /payments/mine/:id/sync` (ParseUUIDPipe), throttle 20/min → `{ id, status, courseId }`
- `POST /payments/webhooks/tabby` (`@Public`, throttle 120/min, `HttpCode 200`) reads header `x-etra-tabby-signature` → `{ received: true }`; `GET` same path → `{ ok: true }`.

- [ ] **Step 1: Failing tests** (controller spec): methods never exposes a secret (`JSON.stringify` has no `sk_`); webhook passes raw body, header and `'TABBY'`; sync passes user id + id.
- [ ] **Step 2–4:** implement; PASS. Startup report prints `تابي: مفعّل (sandbox|live) · webhook ✓/✗` using `TABBY_SECRET_KEY.startsWith('sk_test_')`.
- [ ] **Step 5: Commit** `feat(payments): Tabby endpoints`.

### Task 6: Web building blocks

**Files:** Create `apps/web/public/brand/tabby-badge.svg`, `prototype/lib/tabby.ts`, `prototype/lib/tabby.spec.ts`, `prototype/components/TabbyPromo/TabbyPromo.tsx|.css`, `prototype/components/PaymentMethodPicker/PaymentMethodPicker.tsx|.css`

**Interfaces (Produces):**
```ts
// lib/tabby.ts
export type PaymentMethods = { tabby: { enabled: boolean; publicKey: string | null; merchantCode: string | null } }
export function usePaymentMethods(): PaymentMethods | null         // GET /payments/methods, module-level cache, errors → tabby disabled
export function tabbyMonthlyAmount(total: number): number           // round2(total * 1.015 / 4)
export function tabbyPopupUrl(cfg: { publicKey: string; merchantCode: string }, total: number): string
export const TABBY_METHOD_NAME = 'ادفع لاحقًا مع تابي'
export const TABBY_CANCEL_MESSAGE: string
export type TabbyEligibility = { available: boolean; needsPhone: boolean; message?: string }
export function useTabbyEligibility(args: { enabled: boolean; courseId: string | null; couponCode?: string; phone?: string; amount: number }): { state: 'idle'|'checking'|'ready'; result: TabbyEligibility | null }
// TabbyPromo.tsx
export function TabbyPromo(props: { amount: number; source: 'product' | 'cart'; className?: string }): JSX.Element | null
// PaymentMethodPicker.tsx
export type CheckoutMethod = 'card' | 'tabby'
export function PaymentMethodPicker(props: { courseId: string; amount: number; couponCode?: string; value: CheckoutMethod; onChange(m: CheckoutMethod): void; phone: string; onPhoneChange(v: string): void; onTabbyBlocked?(blocked: boolean): void; cardLabel?: ReactNode }): JSX.Element
```
Rules: eligibility debounced 400 ms on amount/coupon/phone change; while `needsPhone` show phone input (`inputMode="tel"`, `dir="ltr"`, `autoComplete="tel"`); rejection → Tabby radio disabled + approved message + auto-switch to card; network error → Tabby stays available. Promo text: `ادفع 4 دفعات بقيمة {XX.XX} ﷼ شهريًا أو حتى 12 شهرًا.` + button `اعرف المزيد` opening `<Modal>` with `<iframe title="تفاصيل التقسيط مع تابي" src={tabbyPopupUrl(...)}>`. Renders nothing when Tabby disabled.

- [ ] **Step 1: Failing tests** `lib/tabby.spec.ts`: monthly amount (1200 → 304.50), popup URL encodes params and uses `checkout.tabby.sa/promos/product-page/installments/ar/`; source-level assertions (like `EmbeddedCheckout.spec.ts`) that `TabbyPromo.tsx` does not reference `tabby-promo.js` and that no file in `prototype` contains `sk_`.
- [ ] **Step 2–4:** implement; `npx vitest run apps/web/prototype/lib/tabby.spec.ts` PASS.
- [ ] **Step 5: Commit** `feat(web): Tabby promo snippet and payment method picker`.

### Task 7: Wire checkout surfaces

**Files:** Modify `publicScreens.tsx` (CartCheckoutView), `bootcampScreens.tsx` (price block, CouponAsk area, `proceedToPayment`, mobile bar), `PaymentCallbackClient.tsx`, `financePortal.tsx`

- Cart: `<TabbyPromo amount={amountDue} source="cart" />` under the total; replace the single card radio with `<PaymentMethodPicker … cardLabel={existing card label} />`; `checkout()` sends `{ courseId, couponCode?, ...(method==='tabby' ? { method, phone? } : {}) }`; for Tabby: `window.location.assign(result.paymentUrl)` (keep cart); 422 → show message and mark Tabby blocked.
- Bootcamp page: `<TabbyPromo amount={pricing.price} source="product" />` under price when `pricing.kind === 'paid'`; picker rendered above `<CouponAsk>` while `couponFlow.stage !== 'idle'`, amount = `couponFlow.quote?.total ?? pricing.price`; `proceedToPayment` uses the selected method (card path unchanged byte-for-byte in request body).
- Callback: when `gateway=tabby`, call `backendPost('/payments/mine/:id/sync')` on the first poll and every third poll; on `failed` show `TABBY_CANCEL_MESSAGE` if `outcome=cancel`, else approved `not_available` copy; on `paid` call `removeFromCart(courseId)`.
- Finance label: `TABBY: "تابي"`.
- [ ] Verify: `pnpm --filter @etra/web typecheck && pnpm --filter @etra/web lint`; existing `bootcamp-coupon.spec.ts`, `bootcamp-free-enrollment.spec.ts`, `EmbeddedCheckout.spec.ts`, `PaymentCallbackClient.spec.ts` PASS.
- [ ] **Commit** `feat(web): Tabby at cart, bootcamp page and payment result`.

### Task 8: Browser tests + visual check

**Files:** Create `apps/web/e2e/tabby.e2e.ts`

Scenarios (desktop + mobile projects, API mocked via `mockApi`):
1. Tabby enabled + eligible: promo visible on bootcamp page; buy flow shows picker; choosing Tabby + "لا، الدفع مباشرة" posts `{courseId, method:'tabby'}` and navigates to the mocked `https://checkout.tabby.sa/...` (route-fulfilled stub page).
2. `needsPhone`: phone field appears; invalid phone blocks; valid phone is sent in the body.
3. Pre-scoring reject: Tabby radio disabled with approved message; card still works (EmbeddedCheckout opens).
4. Tabby disabled (`/payments/methods` → enabled:false): no promo, no picker — identical to today.
5. Cart: promo updates when coupon changes the total.
6. Callback `?gateway=tabby&outcome=cancel` with FAILED → cancel copy; `outcome=success` + PAID → cart emptied.
7. "اعرف المزيد" opens modal with iframe src on `checkout.tabby.sa`.
Screenshots at 390/768/1440 saved to scratchpad and **read** before claiming done.

- [ ] Run: `pnpm build:web && WEB_OUT_PORT=4199 npx playwright test apps/web/e2e/tabby.e2e.ts apps/web/e2e/purchase.e2e.ts`
- [ ] **Commit** `test(web): Tabby checkout journeys`.

### Task 9: Ops, docs, version

**Files:** Create `scripts/tabby-webhook.mjs`; modify env examples, `README.md`, `RUN.md`, package versions, `docs/releases` (if a release note pattern exists).

- `scripts/tabby-webhook.mjs list|register <url>|remove <id>`: reads `TABBY_SECRET_KEY`, `TABBY_MERCHANT_CODE`, `TABBY_WEBHOOK_SECRET`, `TABBY_API_BASE` from env; register sends `{ url, header: { title: 'X-Etra-Tabby-Signature', value: secret } }`; prints responses without secrets.
- Version bump to 1.16.0 (3 files).
- [ ] Full gate: `pnpm typecheck && pnpm lint && npx vitest run` (from root) PASS.
- [ ] **Commit** `chore: Tabby ops script, docs and v1.16.0`.

### Task 10: Live sandbox verification (no production writes)

- Run API locally against the throwaway DB with test keys; drive Tabby HPP with Playwright using test credentials (`otp.success@tabby.ai` / `+966500000001` / OTP `8888`): success → capture → PAID; `+966500000002` → pre-score reject; `otp.rejected@tabby.ai` → failure; cancel link → cancel; complete OTP then close tab → `reconcileTabbyPending`/sync captures it (webhooks cannot reach localhost — noted).
- Refund the successful sandbox payment via `refundByAdmin` → Tabby `refunds[]` non-empty.
- Record results in the final report; any gap is reported, not hidden.
