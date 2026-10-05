import { deflateSync } from "node:zlib";
import { expect, test, type Page } from "@playwright/test";
import { collectPageErrors, expectNoHorizontalOverflow, mockApi, signIn } from "./fixtures";

/*
 * المدوّنة: المرشد يكتب مقالاً بالكتل (عنوان، فقرة، صورة بتعليق) ويرتّبها
 * ويرسلها للمراجعة؛ الأدمن يراجع ويقبل؛ والقارئ يرى مقالاً بفهرس وصور
 * وتعليقات تحتها ومشاركة ومقالات ذات صلة.
 */

const ORIGIN = "http://127.0.0.1:4173";
const PUBLIC_IMAGE = `${ORIGIN}/editorial/etra-data-fallback.webp`;
const CATEGORY = { id: "c1111111-1111-4111-8111-111111111111", name: "تطوير الويب", slug: "web" };
const AUTHOR = { id: "a1111111-1111-4111-8111-111111111111", fullName: "سارة المطيري", avatarUrl: null, role: "MENTOR", bio: "مطوّرة واجهات ومرشدة في إترا." };
const words = (n: number) => Array.from({ length: n }, (_, i) => `كلمة${i}`).join(" ");

/** صورة PNG بلون واحد — تكفي لمسار الرفع الحقيقي (قراءة، معالجة، رفع، اعتماد). */
function png(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf: Buffer) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x7c)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

/** مسار الرفع الموقّع: تذكرة ← PUT ← اعتماد. */
function storage(path: string): unknown {
  if (path === "/storage/image/upload") return { uploadUrl: `${ORIGIN}/api/__upload`, key: "blog-images/x.webp" };
  if (path === "/__upload") return {};
  if (path === "/storage/image/finalize") return { publicUrl: PUBLIC_IMAGE };
  return undefined;
}

async function upload(scope: ReturnType<Page["locator"]>, width: number, height: number) {
  await scope.locator('input[type="file"]').setInputFiles({ name: "shot.png", mimeType: "image/png", buffer: png(width, height) });
  await scope.getByRole("button", { name: "اعتماد ورفع" }).click();
  await expect(scope.getByRole("img", { name: "معاينة الصورة المحفوظة" })).toBeVisible({ timeout: 15_000 });
}

const ARTICLE_BLOCKS = [
  { id: "h1", type: "heading", level: 2, text: "من أين أبدأ؟" },
  { id: "p1", type: "paragraph", text: "ابدأ **بالأساسيات** ثم اقرأ [دليل MDN](https://developer.mozilla.org) خطوة بخطوة." },
  { id: "i1", type: "image", url: PUBLIC_IMAGE, alt: "محرّر الشيفرة", caption: "الشكل ١: محرّر الشيفرة بعد الإعداد", size: "wide" },
  { id: "h2", type: "heading", level: 2, text: "الأدوات التي تحتاجها" },
  { id: "l1", type: "list", style: "number", items: ["محرّر شيفرة", "متصفّح حديث"] },
  { id: "c1", type: "callout", tone: "tip", title: "نصيحة", text: "اكتب كل يوم ولو قليلاً." },
  { id: "q1", type: "quote", text: "التعلّم بالممارسة أسرع طريق.", cite: "مرشد إترا" },
  { id: "k1", type: "code", language: "js", code: "console.log('مرحبا')" },
];

const POST = {
  id: "p1111111-1111-4111-8111-111111111111",
  title: "دليلك لبدء تطوير الويب",
  slug: "web-start-1a2b3c",
  excerpt: "خطوات عملية قصيرة لمن يبدأ رحلته في تطوير الويب من الصفر حتى أول مشروع.",
  content: `من أين أبدأ؟ ${words(400)}`,
  coverImageUrl: PUBLIC_IMAGE,
  publishedAt: "2026-10-01T09:00:00Z",
  viewCount: 120,
  isFeatured: true,
  category: CATEGORY,
  author: AUTHOR,
};

test("the blog home shows the featured article, categories in the URL and author cards", async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page);
  const calls = await mockApi(context, ({ path }) => {
    if (path === "/blog/featured") return POST;
    if (path === "/blog/categories") return [CATEGORY];
    if (path === "/blog/posts")
      return {
        items: [2, 3, 4].map((n) => ({ ...POST, id: `p${n}111111-1111-4111-8111-111111111111`, slug: `post-${n}`, title: `مقال رقم ${n}`, isFeatured: false })),
        total: 3,
        page: 1,
        pageSize: 9,
        totalPages: 1,
      };
    return undefined;
  });
  await page.goto("/blog");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("معرفة تقنية يكتبها من يعمل بها");
  await expect(page.getByRole("article").filter({ hasText: "مقال مميّز" })).toContainText(POST.title);
  await expect(page.getByRole("list", { name: "قائمة المقالات" }).getByRole("listitem")).toHaveCount(3);
  // المميّز لا يتكرّر في الشبكة
  expect(calls.find((c) => c.path === "/blog/posts")?.request.url()).toContain(`exclude=${POST.id}`);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("blog-home.png"), fullPage: true });

  await page.getByRole("group", { name: "تصنيفات" }).getByRole("button", { name: CATEGORY.name }).click();
  await expect(page).toHaveURL(new RegExp(`category=${CATEGORY.id}`));
  await expect.poll(() => calls.filter((c) => c.path === "/blog/posts").at(-1)?.request.url()).toContain(`categoryId=${CATEGORY.id}`);
  await expect(page.getByRole("status").filter({ hasText: CATEGORY.name })).toBeVisible();
  expect(errors).toEqual([]);
});

test("an article reads beautifully: outline, captions under images, lightbox, share and related", async ({ page, context }, testInfo) => {
  const errors = collectPageErrors(page);
  await mockApi(context, ({ path }) => {
    if (path === `/blog/posts/${POST.slug}`)
      return { ...POST, blocks: ARTICLE_BLOCKS, related: [{ ...POST, id: "r1", slug: "related-1", title: "مقال ذو صلة" }] };
    return undefined;
  });
  await page.goto(`/blog/${POST.slug}`);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(POST.title);
  await expect(page.getByText(AUTHOR.fullName).first()).toBeVisible();

  const body = page.locator(".br-body");
  // الترتيب كما رتّبه الكاتب: الصورة تحت الفقرة، وتعليقها تحتها
  const order = await body.locator(".bb-h, .bb-p, figure, .bb-list, .bb-callout, .bb-quote, .bb-code").evaluateAll((els) =>
    els.map((el) => el.className.split(" ")[0]),
  );
  expect(order).toEqual(["bb-h", "bb-p", "bb-figure", "bb-h", "bb-list", "bb-callout", "bb-quote", "bb-code"]);
  await expect(body.locator("figure figcaption").first()).toHaveText("الشكل ١: محرّر الشيفرة بعد الإعداد");
  await expect(body.locator(".bb-p strong")).toHaveText("بالأساسيات");
  await expect(body.getByRole("link", { name: "دليل MDN" })).toHaveAttribute("rel", /nofollow/);

  if (testInfo.project.name === "desktop") {
    const toc = page.getByRole("complementary", { name: "في هذا المقال" });
    await expect(toc.getByRole("link")).toHaveCount(2);
    await expect(toc.getByRole("link", { name: "الأدوات التي تحتاجها" })).toHaveAttribute("href", "#section-h2");
  }

  await body.getByRole("button", { name: /تكبير الصورة/ }).click();
  const viewer = page.getByRole("dialog", { name: "عارض الصور" });
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);

  await expect(page.getByRole("link", { name: "مشاركة عبر واتساب" })).toHaveAttribute("href", /wa\.me/);
  await expect(page.getByRole("region", { name: "عن الكاتب" })).toContainText(AUTHOR.bio);
  await expect(page.getByRole("region", { name: "اقرأ أيضاً" })).toContainText("مقال ذو صلة");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("blog-article.png"), fullPage: true });
  expect(errors).toEqual([]);
});

test("a mentor writes, arranges and submits an article with an image under the text", async ({ page, context }, testInfo) => {
  test.setTimeout(90_000);
  await signIn(context, "MENTOR");
  const errors = collectPageErrors(page);
  const id = "m1111111-1111-4111-8111-111111111111";
  let stored: Record<string, unknown> | null = null;
  let status = "DRAFT";
  const view = () => ({
    id,
    slug: "article-abc123",
    status,
    content: "",
    publishedAt: null,
    submittedAt: status === "PENDING_REVIEW" ? "2026-10-05T09:00:00Z" : null,
    reviewNote: null,
    revisionSubmittedAt: null,
    revisionNote: null,
    hasRevision: false,
    updatedAt: "2026-10-05T09:00:00Z",
    ...stored,
    editing: null,
  });
  const calls = await mockApi(context, ({ method, path, body }) => {
    const s = storage(path);
    if (s) return s;
    if (path === "/blog/categories") return [CATEGORY];
    if (path === "/blog/mine" && method === "GET") return [];
    if (path === "/blog/mine" && method === "POST") {
      stored = body as Record<string, unknown>;
      return view();
    }
    if (path === `/blog/mine/${id}` && method === "PUT") {
      stored = body as Record<string, unknown>;
      return view();
    }
    if (path === `/blog/mine/${id}` && method === "GET") return view();
    if (path === `/blog/mine/${id}/submit`) {
      status = "PENDING_REVIEW";
      return view();
    }
    return undefined;
  });

  await page.goto("/mentor/blog");
  await expect(page.getByRole("heading", { name: "شارك خبرتك بأول مقال" })).toBeVisible();
  await page.getByRole("link", { name: "ابدأ الكتابة" }).click();
  await expect(page).toHaveURL(/\/mentor\/blog\/new$/);

  await page.getByRole("textbox", { name: "عنوان المقال" }).fill("دليلك لبدء تطوير الويب");
  await page.getByPlaceholder(/سطران يشدّان القارئ/).fill("خطوات عملية قصيرة لمن يبدأ رحلته في تطوير الويب من الصفر حتى أول مشروع.");
  await page.getByLabel("تصنيف المقال").selectOption(CATEGORY.id);
  await upload(page.getByRole("region", { name: "صورة الغلاف" }), 1280, 720);

  const palette = page.locator(".be-palette");
  await palette.getByRole("button", { name: /^فقرة/ }).click();
  await page.getByRole("textbox", { name: "نص الفقرة" }).fill(`أول ما تحتاجه **أساس متين**. ${words(130)}`);
  await palette.getByRole("button", { name: /^صورة/ }).click();
  const imageBlock = page.getByRole("listitem", { name: "صورة ٢" });
  await upload(imageBlock, 900, 500);
  await imageBlock.getByLabel("وصف الصورة").fill("محرّر الشيفرة");
  await imageBlock.getByLabel("تعليق تحت الصورة").fill("الشكل ١: محرّر الشيفرة");
  await imageBlock.getByRole("button", { name: "عريضة" }).click();

  // عنوان يُضاف في النهاية ثم يُرفع إلى أول المقال
  await palette.getByRole("button", { name: /^عنوان/ }).click();
  await page.getByRole("textbox", { name: "نص العنوان" }).fill("من أين أبدأ؟");
  await page.getByRole("button", { name: "نقل عنوان ٣ لأعلى" }).click();
  await page.getByRole("button", { name: "نقل عنوان ٢ لأعلى" }).click();
  await expect(page.getByRole("list", { name: "كتل المقال" }).getByRole("listitem").first()).toHaveAttribute("aria-label", "عنوان ١");

  await expect(page.getByRole("region", { name: "جاهزية المقال" })).toContainText("المقال جاهز");
  await page.getByRole("tab", { name: "معاينة" }).click();
  const preview = page.getByRole("article", { name: "معاينة المقال" });
  await expect(preview.locator("figure figcaption")).toHaveText("الشكل ١: محرّر الشيفرة");
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("mentor-preview.png"), fullPage: true });
  await page.getByRole("tab", { name: "تحرير" }).click();
  await page.screenshot({ path: testInfo.outputPath("mentor-editor.png"), fullPage: true });

  await page.getByRole("button", { name: "حفظ المسودة" }).click();
  await expect(page).toHaveURL(new RegExp(`/mentor/blog/${id}$`));
  const created = calls.find((c) => c.path === "/blog/mine" && c.method === "POST")?.body as {
    categoryId: string;
    coverImageUrl: string;
    blocks: Array<{ type: string; caption?: string; size?: string }>;
  };
  expect(created.blocks.map((b) => b.type)).toEqual(["heading", "paragraph", "image"]);
  expect(created.blocks[2]).toMatchObject({ caption: "الشكل ١: محرّر الشيفرة", size: "wide" });
  expect(created).toMatchObject({ categoryId: CATEGORY.id, coverImageUrl: PUBLIC_IMAGE });

  await page.getByRole("button", { name: "إرسال للمراجعة" }).click();
  await expect(page.getByText(/أُرسل مقالك للمراجعة/)).toBeVisible();
  await expect(page.getByRole("button", { name: "سحب من المراجعة" })).toBeVisible();
  expect(calls.some((c) => c.path === `/blog/mine/${id}/submit`)).toBe(true);
  expect(errors).toEqual([]);
});

test("admin reviews a mentor's article, approves it, and manages categories", async ({ page, context }, testInfo) => {
  await signIn(context, "ADMIN");
  const errors = collectPageErrors(page);
  const pending = {
    ...POST,
    status: "PENDING_REVIEW",
    isFeatured: false,
    submittedAt: "2026-10-04T09:00:00Z",
    updatedAt: "2026-10-04T09:00:00Z",
    reviewNote: null,
    revisionSubmittedAt: null,
    revisionNote: null,
    author: { ...AUTHOR, email: "sara@example.test" },
  };
  const calls = await mockApi(context, ({ method, path }) => {
    if (path === "/blog/admin/posts") return [pending];
    if (path === `/blog/admin/posts/${POST.id}`)
      return {
        ...pending,
        categoryId: CATEGORY.id,
        blocks: [...ARTICLE_BLOCKS.slice(0, 3), { id: "p2", type: "paragraph", text: words(130) }],
        content: "",
        publishedAt: null,
        hasRevision: false,
        editing: null,
      };
    if (path === "/blog/categories") return [CATEGORY];
    if (method === "POST" && path.endsWith("/review")) return { ...pending, status: "PUBLISHED" };
    if (method === "POST" && path === "/blog/admin/categories") return { id: "c2", name: "البيانات" };
    return undefined;
  });

  await page.goto("/admin/blog");
  const queue = page.getByRole("list", { name: "مقالات بانتظار المراجعة" });
  await expect(queue.getByRole("listitem")).toHaveCount(1);
  await expect(page.getByRole("tab", { name: /بانتظار المراجعة/ })).toContainText("١");
  await page.screenshot({ path: testInfo.outputPath("admin-queue.png"), fullPage: true });
  await queue.getByRole("link", { name: "مراجعة" }).click();

  const paper = page.getByRole("article", { name: "المقال المرسل" });
  await expect(paper.locator("figure figcaption")).toHaveText("الشكل ١: محرّر الشيفرة بعد الإعداد");
  const decision = page.getByRole("complementary", { name: "قرار المراجعة" });
  await expect(decision).toContainText(AUTHOR.fullName);
  await expect(decision.getByRole("button", { name: "طلب تعديل" })).toBeDisabled();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath("admin-review.png"), fullPage: true });
  await decision.getByRole("button", { name: "قبول ونشر" }).click();
  await expect(decision.getByText("نُشر المقال، ووصل الكاتب إشعار.")).toBeVisible();
  expect(calls.find((c) => c.path.endsWith("/review"))?.body).toEqual({ decision: "APPROVE" });

  await page.goto("/admin/blog");
  await page.getByRole("tab", { name: "التصنيفات" }).click();
  await page.getByLabel("اسم التصنيف الجديد").fill("البيانات");
  await page.getByRole("button", { name: "إضافة" }).click();
  await expect.poll(() => calls.find((c) => c.path === "/blog/admin/categories")?.body).toEqual({ name: "البيانات" });
  expect(errors).toEqual([]);
});
