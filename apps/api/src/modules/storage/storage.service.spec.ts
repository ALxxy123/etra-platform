import { BadRequestException, ForbiddenException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { IMAGE_PURPOSES, StorageService, isImagePurpose, type ImagePurpose } from "./storage.service";

function build() {
  const files = {
    name: "R2",
    getUploadUrl: vi.fn(async (key: string) => `https://r2.test/${key}?sig=x`),
    getObjectMetadata: vi.fn(async () => ({
      contentLength: 2_000_000,
      contentType: "image/png",
    })),
    deleteObject: vi.fn(async () => undefined),
    getPublicUrl: (key: string) => `https://files.etra.sa/${key}`,
  };
  const service = new StorageService({} as never, files as never, {} as never);
  return { service, files };
}

describe("StorageService.createFileUpload", () => {
  it("يرفض أنواع الملفات الخطرة", async () => {
    const { service, files } = build();

    await expect(
      service.createFileUpload("x.pdf", "text/html"),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createFileUpload("x.svg", "image/svg+xml"),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.getUploadUrl).not.toHaveBeenCalled();
  });

  it.each([["دليل.HTML", "text/html"], ["guide.htm", "application/octet-stream"]])(
    "signs %s as an inert, size-bound object",
    async (name, contentType) => {
      const { service, files } = build();
      const ticket = await service.createFileUpload(name, contentType, 128);
      expect(ticket.key).toMatch(/^lesson-html\/\d{4}-\d{2}-\d{2}\/[^/]+\.txt$/);
      expect(ticket.contentType).toBe("application/octet-stream");
      expect(files.getUploadUrl).toHaveBeenCalledWith(ticket.key, "application/octet-stream", 128);
      await expect(service.createFileUpload(name, contentType, 5 * 1024 * 1024 + 1))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(files.getUploadUrl).toHaveBeenCalledTimes(1);
    },
  );

  it("يطلب تحديث الصفحة حين ترفع نسخة قديمة ملف HTML بلا حجم", async () => {
    const { service, files } = build();
    await expect(service.createFileUpload("guide.html", "text/html")).rejects.toThrow(
      "حدّث الصفحة",
    );
    expect(files.getUploadUrl).not.toHaveBeenCalled();
  });

  it("يقبل النوع مع معاملاته وبأحرف كبيرة", async () => {
    const { service } = build();

    await expect(
      service.createFileUpload("a.txt", "TEXT/PLAIN; charset=utf-8"),
    ).resolves.toMatchObject({
      uploadUrl: expect.stringContaining("https://r2.test/"),
    });
  });

  it("يقبل ZIP ويندوز ويوقّع على الاسم الموحَّد", async () => {
    const { service, files } = build();

    const ticket = await service.createFileUpload(
      "مصادر EVE-NG.zip",
      "application/x-zip-compressed",
    );

    expect(ticket.contentType).toBe("application/zip");
    expect(files.getUploadUrl).toHaveBeenCalledWith(ticket.key, "application/zip");
  });

  it("يستنتج النوع من اللاحقة حين لا يعرفه المتصفّح — ولا يفتح نوعاً جديداً", async () => {
    const { service } = build();

    await expect(
      service.createFileUpload("lab.zip", "application/octet-stream"),
    ).resolves.toMatchObject({ contentType: "application/zip" });
    await expect(service.createFileUpload("notes.docx", "")).resolves.toMatchObject({
      contentType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(
      service.createFileUpload("x.html", "application/octet-stream"),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createFileUpload("x.zip", "text/html"),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("لا يستعمل الاسم الأصلي مفتاحاً — يمنع الخروج من المسار", async () => {
    const { service } = build();

    const { key } = await service.createFileUpload(
      "../../etc/passwd.pdf",
      "application/pdf",
    );

    expect(key).not.toContain("..");
    expect(key.split("/")).toHaveLength(2); // التاريخ + الاسم فقط
    expect(key.endsWith(".pdf")).toBe(true);
  });

  it("يبقي الاسم العربي مقروءاً ويضمن التفرّد", async () => {
    const { service } = build();

    const first = await service.createFileUpload(
      "ملخص الدرس.pdf",
      "application/pdf",
    );
    const second = await service.createFileUpload(
      "ملخص الدرس.pdf",
      "application/pdf",
    );

    expect(first.key).toContain("ملخص-الدرس");
    expect(first.key).not.toBe(second.key);
  });

  it("يعيد الرابط العام مطابقاً للمفتاح", async () => {
    const { service } = build();

    const result = await service.createFileUpload(
      "slides.pdf",
      "application/pdf",
    );

    expect(result.publicUrl).toBe(`https://files.etra.sa/${result.key}`);
  });
});

const asUser = (role: string) => ({ id: "u1", role }) as never;
const ADMIN = asUser("ADMIN");
const MENTOR = asUser("MENTOR");
const STUDENT = asUser("STUDENT");

describe("StorageService.createImageUpload", () => {
  it("issues only product-image types under a dedicated prefix", async () => {
    const { service, files } = build();
    const ticket = await service.createImageUpload(
      "product-images",
      ADMIN,
      "غلاف.png",
      "image/png",
      2_000_000,
    );
    expect(ticket.key).toMatch(/^product-images\/\d{4}-\d{2}-\d{2}\//);
    expect(ticket.uploadUrl).toContain("https://r2.test/");
    expect(files.getUploadUrl).toHaveBeenCalledWith(ticket.key, "image/png", 2_000_000);
  });

  it.each(Object.keys(IMAGE_PURPOSES) as ImagePurpose[])(
    'passes the validated size to the signer for %s before finalize',
    async (purpose) => {
      const { service, files } = build();
      const size = IMAGE_PURPOSES[purpose].maxBytes;
      const ticket = await service.createImageUpload(purpose, ADMIN, 'image.png', 'image/png', size);
      expect(files.getUploadUrl).toHaveBeenCalledWith(ticket.key, 'image/png', size);
      expect(files.getObjectMetadata).not.toHaveBeenCalled();
      await expect(service.createImageUpload(purpose, ADMIN, 'image.png', 'image/png', size + 1))
        .rejects.toBeInstanceOf(BadRequestException);
      expect(files.getUploadUrl).toHaveBeenCalledTimes(1);
    },
  );

  it.each([
    ["x.svg", "image/svg+xml", 20_000],
    ["x.gif", "image/gif", 20_000],
    ["x.png", "image/png", 12 * 1024 * 1024 + 1],
  ])("rejects an invalid product image %s", async (name, type, size) => {
    const { service, files } = build();
    await expect(
      service.createImageUpload("product-images", ADMIN, name, type, size),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.getUploadUrl).not.toHaveBeenCalled();
  });

  it("publishes only after checking actual R2 metadata", async () => {
    const { service, files } = build();
    const ticket = await service.createImageUpload(
      "product-images",
      ADMIN,
      "cover.webp",
      "image/webp",
      100,
    );
    files.getObjectMetadata.mockResolvedValue({
      contentLength: 100,
      contentType: "image/webp",
    });
    await expect(
      service.finalizeImageUpload("product-images", ADMIN, ticket.key),
    ).resolves.toEqual({
      publicUrl: `https://files.etra.sa/${ticket.key}`,
    });
  });

  it("deletes an object whose actual size exceeds the limit", async () => {
    const { service, files } = build();
    const key = "product-images/2026-08-30/cover-abc.webp";
    files.getObjectMetadata.mockResolvedValue({
      contentLength: 12 * 1024 * 1024 + 1,
      contentType: "image/webp",
    });
    await expect(
      service.finalizeImageUpload("product-images", ADMIN, key),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.deleteObject).toHaveBeenCalledWith(key);
  });
});

/**
 * صلاحية الرفع تتبع الغرض لا المسار.
 *
 * كان مسار الصور الوحيد محصوراً بـ`@Roles(ADMIN, MENTOR)`، فالطالب لا يملك
 * سبيلاً لرفع صورة حسابه أصلاً. وفتح المسار للجميع كان سيمنح الطالب رفع
 * أيقونات الأوسمة وأغلفة المدوّنة معه.
 */
describe("StorageService — صلاحية الرفع بحسب الغرض", () => {
  it("قالب الشهادة صورة حتى ٨MB وللأدمن وحده", async () => {
    const { service } = build();
    await expect(service.createImageUpload("certificate-templates" as never, MENTOR, "x.png", "image/png", 10_000)).rejects.toBeInstanceOf(ForbiddenException);
    await expect(service.createImageUpload("certificate-templates" as never, ADMIN, "x.png", "image/png", 8 * 1024 * 1024)).resolves.toMatchObject({ key: expect.stringMatching(/^certificate-templates\//) });
    await expect(service.createImageUpload("certificate-templates" as never, ADMIN, "x.png", "image/png", 8 * 1024 * 1024 + 1)).rejects.toBeInstanceOf(BadRequestException);
    await expect(service.createImageUpload("certificate-templates" as never, ADMIN, "x.webp", "image/webp", 10_000)).rejects.toBeInstanceOf(BadRequestException);
  });
  it("صورة الحساب متاحة لكل مستخدم مصادَق", async () => {
    const { service } = build();
    await expect(
      service.createImageUpload("avatars", STUDENT, "me.webp", "image/webp", 50_000),
    ).resolves.toMatchObject({ key: expect.stringMatching(/^avatars\//) });
  });

  it("أيقونة الوسام للأدمن وحده — لا المرشد ولا الطالب", async () => {
    const { service, files } = build();
    for (const user of [MENTOR, STUDENT]) {
      await expect(
        service.createImageUpload("badge-icons", user, "b.png", "image/png", 5_000),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
    expect(files.getUploadUrl).not.toHaveBeenCalled();
    await expect(
      service.createImageUpload("badge-icons", ADMIN, "b.png", "image/png", 5_000),
    ).resolves.toMatchObject({ key: expect.stringMatching(/^badge-icons\//) });
  });

  it("غلاف المدوّنة للأدمن والمرشد لا للطالب", async () => {
    const { service } = build();
    await expect(
      service.createImageUpload("blog-covers", STUDENT, "c.webp", "image/webp", 50_000),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.createImageUpload("blog-covers", MENTOR, "c.webp", "image/webp", 50_000),
    ).resolves.toMatchObject({ key: expect.stringMatching(/^blog-covers\//) });
  });

  it("لكل غرض حدّ حجمه: الوسام ٢MB لا ١٢MB", async () => {
    const { service } = build();
    await expect(
      service.createImageUpload(
        "badge-icons",
        ADMIN,
        "b.png",
        "image/png",
        3 * 1024 * 1024,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });

  it("لا يُعتمد مفتاح غرضٍ تحت اسم غرضٍ آخر", async () => {
    const { service, files } = build();
    await expect(
      service.finalizeImageUpload(
        "avatars",
        STUDENT,
        "badge-icons/2026-08-30/icon-abc.png",
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.getObjectMetadata).not.toHaveBeenCalled();
  });

  it("الاعتماد يفحص الصلاحية أيضاً — لا تكفي تذكرةٌ صدرت", async () => {
    const { service } = build();
    await expect(
      service.finalizeImageUpload(
        "badge-icons",
        STUDENT,
        "badge-icons/2026-08-30/icon-abc.png",
      ),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  /*
   * ⚠️ إثبات الطالب لم يعد غرض رفعٍ عام: كان يُرفع إلى الحاوية العامة فيفتح
   * وثيقة هوية الطالب كلُّ من وصله الرابط. صار يُرفع مع الطلب نفسه ويُحفظ
   * خاصّاً (`POST /student-verification/proof`).
   */
  it("لا يقبل غرض student-proofs في التخزين العام", () => {
    expect(isImagePurpose("student-proofs")).toBe(false);
  });

  it("لا يقبل PDF في أي غرض صور عام", async () => {
    const { service } = build();
    await expect(
      service.createImageUpload(
        "product-images",
        ADMIN,
        "cover.pdf",
        "application/pdf",
        900_000,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
  });
});
