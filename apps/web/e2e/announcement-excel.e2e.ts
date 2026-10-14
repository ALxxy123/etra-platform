import ExcelJS from "exceljs";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import {
  collectPageErrors,
  expectNoHorizontalOverflow,
  mockApi,
  signIn,
} from "./fixtures";

for (const format of ["standard", "namespace-prefixed"] as const) {
  test(`Excel ${format} import previews, deduplicates, saves and sends an external campaign after confirmation`, async ({
    context,
    page,
  }) => {
    await signIn(context, "ADMIN");
    const errors = collectPageErrors(page);
    let row: Record<string, unknown> = {
      id: "excel-draft",
      title: "حملة التسجيل",
      body: "تعرف على معسكرات إترا",
      audience: "ALL",
      externalAudience: false,
      externalRecipients: [],
      isPublished: false,
      scheduledAt: null,
      publishedAt: null,
      expiresAt: null,
      imageUrls: [],
      notifyInApp: true,
      sendEmail: false,
      personalize: true,
      excludeEnrolled: true,
      ctaLabel: null,
      ctaUrl: null,
      emailSubject: null,
      preheader: null,
      featuredCourseId: null,
      lastTestSentAt: null,
      updatedAt: new Date().toISOString(),
      state: "DRAFT",
      notifiedCount: 0,
      emailQueuedCount: 0,
      emailedCount: 0,
      emailFailedCount: 0,
    };
    const calls = await mockApi(context, ({ path, method, body }) => {
      if (path === "/announcements/admin")
        return [{ ...row, externalRecipients: undefined }];
      if (path === "/announcements/admin/audience-preview") {
        const input = body as { externalRecipients?: unknown[] };
        return {
          recipients: input.externalRecipients?.length ?? 0,
          emailable: input.externalRecipients?.length ?? 0,
          optedOut: 0,
          registered: 0,
          unverified: 0,
          mailConfigured: true,
        };
      }
      if (path === "/announcements/admin/excel-draft" && method === "GET")
        return row;
      if (path === "/announcements/admin/excel-draft" && method === "PATCH") {
        row = {
          ...row,
          ...(body as object),
          updatedAt: new Date().toISOString(),
        };
        return row;
      }
      if (path.endsWith("/preview-link")) return { token: "preview" };
      if (path.endsWith("/publish"))
        return { ...row, isPublished: true, emailQueuedCount: 2 };
      return undefined;
    });
    const book = new ExcelJS.Workbook();
    const sheet = book.addWorksheet("المستلمون");
    sheet.addRows([
      ["الاسم", "البريد الإلكتروني"],
      ["سارة", " SARA@example.com "],
      ["مكرر", "sara@example.com"],
      ["خالد", "invalid"],
      ["نورة", "noura@example.com"],
    ]);
    const buffer =
      format === "namespace-prefixed"
        ? await readFile(
            new URL(
              "./fixtures/external-audience-prefixed.xlsx",
              import.meta.url,
            ),
          )
        : Buffer.from(await book.xlsx.writeBuffer());
    await page.goto("/admin/announcements");
    await page.getByRole("button", { name: "تعديل", exact: true }).click();
    await page.getByLabel("مصدر الجمهور").selectOption("external");
    const downloading = page.waitForEvent("download");
    await page.getByRole("button", { name: "تحميل قالب Excel" }).click();
    const download = await downloading;
    expect(download.suggestedFilename()).toBe("etra-marketing-audience.xlsx");
    const templatePath = await download.path();
    expect(templatePath).not.toBeNull();
    const template = new ExcelJS.Workbook();
    await template.xlsx.load(
      new Uint8Array(await readFile(templatePath!)).buffer,
    );
    expect(template.worksheets[0]?.getRow(1).getCell(1).text).toBe("الاسم");
    expect(template.worksheets[0]?.getRow(1).getCell(2).text).toBe(
      "البريد الإلكتروني",
    );
    await page.getByLabel("ملف Excel للمستلمين").setInputFiles({
      name: "audience.xlsx",
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      buffer,
    });
    await expect(page.getByText("2 عنوان صالح · 2 صف مستبعد")).toBeVisible();
    await expect(
      page.getByRole("cell", { name: "sara@example.com", exact: true }),
    ).toBeVisible();
    expect(calls.filter((call) => call.path.endsWith("/publish"))).toHaveLength(
      0,
    );
    await page
      .getByRole("button", { name: "اعتماد القائمة واستبدال القائمة الحالية" })
      .click();
    await expect(page.getByText("القائمة المعتمدة: 2 مستلم")).toBeVisible();
    await expect(
      page.getByRole("checkbox", { name: /داخل المنصة/ }),
    ).not.toBeChecked();
    await expect(
      page.getByRole("checkbox", { name: /داخل المنصة/ }),
    ).toBeDisabled();
    await page
      .getByRole("button", { name: "كل الإعلانات", exact: true })
      .click();
    expect(row.externalRecipients).toEqual([
      { email: "sara@example.com", fullName: "سارة" },
      { email: "noura@example.com", fullName: "نورة" },
    ]);
    await page.getByRole("button", { name: "تعديل", exact: true }).click();
    await expect(page.getByText("القائمة المعتمدة: 2 مستلم")).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.getByRole("button", { name: "إرسال الآن", exact: true }).click();
    await page.getByRole("button", { name: /أرسل الآن إلى/ }).click();
    await expect(
      page.getByRole("button", { name: "إعلان جديد", exact: true }),
    ).toBeVisible();
    expect(calls.filter((call) => call.path.endsWith("/publish"))).toHaveLength(
      1,
    );
    expect(errors).toEqual([]);
  });
}

test('unreadable Excel files show an Arabic explanation instead of a parser exception', async ({ context, page }) => {
  await signIn(context, 'ADMIN');
  await mockApi(context, ({ path }) => {
    if (path === '/announcements/admin/audience-preview') return {
      recipients: 0, emailable: 0, optedOut: 0, unverified: 0, mailConfigured: true,
    };
    return undefined;
  });
  await page.goto('/admin/announcements');
  await page.getByRole('button', { name: 'إعلان جديد', exact: true }).click();
  await page.getByLabel('مصدر الجمهور').selectOption('external');
  await page.getByLabel('ملف Excel للمستلمين').setInputFiles({
    name: 'unreadable.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from('not a workbook'),
  });
  await expect(page.getByRole('alert').filter({ hasText: 'تعذّر قراءة ملف Excel' })).toBeVisible();
  await expect(page.getByText(/Cannot read properties/)).toHaveCount(0);
});

test("external unsubscribe waits for confirmation and works without signing in", async ({
  context,
  page,
}) => {
  const calls = await mockApi(context, ({ path, method }) => {
    if (path === "/announcements/external-unsubscribe" && method === "GET")
      return { valid: true, key: "news" };
    if (path === "/announcements/external-unsubscribe" && method === "POST")
      return { unsubscribed: true };
    return undefined;
  });
  await page.goto("/email/unsubscribe?source=external&token=test-token");
  await expect(
    page.getByRole("button", { name: "تأكيد الإيقاف" }),
  ).toBeVisible();
  expect(calls.some((call) => call.method === "POST")).toBe(false);
  await page.getByRole("button", { name: "تأكيد الإيقاف" }).click();
  await expect(
    page.getByText(
      "لن تصلك حملات إترا المرسلة إلى القوائم الخارجية بعد الآن، حتى عند إعادة استيراد بريدك.",
    ),
  ).toBeVisible();
  expect(
    calls.filter(
      (call) =>
        call.method === "POST" &&
        call.path === "/announcements/external-unsubscribe",
    ),
  ).toHaveLength(1);
});
