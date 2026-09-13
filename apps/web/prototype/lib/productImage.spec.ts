import { describe, expect, it } from "vitest";
import {
  cropForSpec,
  IMAGE_SPECS,
  coverCrop,
  cropPreviewStyle,
  outputSize,
  validateProductImage,
} from "./productImage";

describe("product image validation", () => {
  it("accepts only jpeg/png/webp within 12MB and at least 1280×720", () => {
    expect(
      validateProductImage(
        { type: "image/webp", size: 2_000_000 },
        { width: 1920, height: 1080 },
      ),
    ).toBeNull();
    expect(
      validateProductImage(
        { type: "image/svg+xml", size: 1 },
        { width: 1920, height: 1080 },
      ),
    ).toMatch(/JPG|PNG|WebP/);
    expect(
      validateProductImage(
        { type: "image/png", size: 13 * 1024 * 1024 },
        { width: 1920, height: 1080 },
      ),
    ).toMatch(/12MB/);
    expect(
      validateProductImage(
        { type: "image/png", size: 1 },
        { width: 1200, height: 700 },
      ),
    ).toMatch(/1280×720/);
  });
});

describe("16:9 crop", () => {
  it("centers a landscape source and clamps offsets", () => {
    expect(coverCrop({ width: 2400, height: 1600 }, 1, 0, 0)).toEqual({
      x: 0,
      y: 125,
      width: 2400,
      height: 1350,
    });
    const moved = coverCrop({ width: 2400, height: 1600 }, 1.2, 99, -99);
    expect(moved.x).toBeGreaterThanOrEqual(0);
    expect(moved.y).toBeGreaterThanOrEqual(0);
    expect(moved.x + moved.width).toBeLessThanOrEqual(2400);
  });

  it("never upscales output", () => {
    expect(outputSize({ x: 0, y: 0, width: 1600, height: 900 })).toEqual({
      width: 1600,
      height: 900,
    });
    expect(outputSize({ x: 0, y: 0, width: 3200, height: 1800 })).toEqual({
      width: 1920,
      height: 1080,
    });
  });

  it("maps the exact saved crop rectangle into the preview frame", () => {
    const source = { width: 2400, height: 1600 };
    const crop = coverCrop(source, 1.5, 1, -1);
    expect(cropPreviewStyle(source, crop)).toEqual({
      width: `${(source.width / crop.width) * 100}%`,
      height: `${(source.height / crop.height) * 100}%`,
      left: `${(-crop.x / crop.width) * 100}%`,
      top: `${(-crop.y / crop.height) * 100}%`,
    });
  });
});

/*
 * المعاينة كانت تُرسم بعرض ٥٢٠ بكسل لكل مواصفة، وصورة الحساب تُحفظ ٨٠٠×٨٠٠.
 * فعلى شاشة 2x يُطلب ١٠٤٠ بكسل جهاز من مصدر ٨٠٠ — تكبيرٌ تظهر معه الصورة
 * ضبابية في الملف الشخصي رغم سلامة الرفع.
 *
 * الاختبار على الثابتة لا على الرقم: أي مواصفة تُضاف لاحقاً بمعاينة أكبر
 * ممّا تحفظه ستفشل هنا قبل أن يراها مستخدم.
 */
describe("preview never outruns the stored resolution", () => {
  it("keeps every spec sharp on a 2x display", () => {
    for (const [name, spec] of Object.entries(IMAGE_SPECS)) {
      expect(
        spec.preview.maxPx * 2,
        `معاينة ${name} تتجاوز ما تحفظه المواصفة`,
      ).toBeLessThanOrEqual(spec.max.width);
    }
  });

  it("shows the account picture as the circle it actually is", () => {
    expect(IMAGE_SPECS.avatar.preview.round).toBe(true);
    expect(IMAGE_SPECS.product.preview.round).toBe(false);
  });
});

describe("partner logo — whole image, PNG", () => {
  it("keeps the entire logo instead of cropping it to the frame ratio", () => {
    const square = { width: 400, height: 400 };
    expect(cropForSpec(square, IMAGE_SPECS.partnerLogo, 2, 1, 1)).toEqual({
      x: 0,
      y: 0,
      width: 400,
      height: 400,
    });
  });

  it("still crops cover specs by their ratio", () => {
    const crop = cropForSpec({ width: 1600, height: 1600 }, IMAGE_SPECS.product);
    expect(crop.width / crop.height).toBeCloseTo(16 / 9);
  });

  it("stores logos as PNG with transparency so the certificate PDF can embed them", () => {
    expect(IMAGE_SPECS.partnerLogo).toMatchObject({
      format: "png",
      fit: "contain",
      transparent: true,
      purpose: "partner-logos",
    });
  });
});
