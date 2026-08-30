import { BadRequestException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";
import { StorageService } from "./storage.service";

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
      service.createFileUpload("x.html", "text/html"),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.createFileUpload("x.svg", "image/svg+xml"),
    ).rejects.toBeInstanceOf(BadRequestException);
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

describe("StorageService.createProductImageUpload", () => {
  it("issues only product-image types under a dedicated prefix", async () => {
    const { service, files } = build();
    const ticket = await service.createProductImageUpload(
      "غلاف.png",
      "image/png",
      2_000_000,
    );
    expect(ticket.key).toMatch(/^product-images\/\d{4}-\d{2}-\d{2}\//);
    expect(ticket.uploadUrl).toContain("https://r2.test/");
    expect(files.getUploadUrl).toHaveBeenCalledWith(ticket.key, "image/png");
  });

  it.each([
    ["x.svg", "image/svg+xml", 20_000],
    ["x.gif", "image/gif", 20_000],
    ["x.png", "image/png", 12 * 1024 * 1024 + 1],
  ])("rejects an invalid product image %s", async (name, type, size) => {
    const { service, files } = build();
    await expect(
      service.createProductImageUpload(name, type, size),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.getUploadUrl).not.toHaveBeenCalled();
  });

  it("publishes only after checking actual R2 metadata", async () => {
    const { service, files } = build();
    const ticket = await service.createProductImageUpload(
      "cover.webp",
      "image/webp",
      100,
    );
    files.getObjectMetadata.mockResolvedValue({
      contentLength: 100,
      contentType: "image/webp",
    });
    await expect(
      service.finalizeProductImageUpload(ticket.key),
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
      service.finalizeProductImageUpload(key),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(files.deleteObject).toHaveBeenCalledWith(key);
  });
});
