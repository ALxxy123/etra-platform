import { describe, expect, it } from "vitest";
import { PDFDocument } from "pdf-lib";
import { validateMentorCv, MENTOR_CV_MAX_BYTES } from "./mentor-cv";
import {
  mentorSearchSchema,
  mentorTriageSchema,
} from "./dto/mentor-application.dto";
import { createMentorApplicationSchema } from "@etra/validators";

describe("mentor application files and admin filters", () => {
  it("accepts a real PDF and stores a safe download name", async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    const buffer = Buffer.from(await doc.save());
    const file = await validateMentorCv({
      buffer,
      mimetype: "application/pdf",
      originalname: "../name.pdf",
    });
    expect(file.name).toBe("CV.pdf");
    expect(Buffer.from(file.data)).toEqual(buffer);
  });
  it("rejects missing, oversized and disguised files", async () => {
    await expect(validateMentorCv()).rejects.toThrow();
    for (const buffer of [
      Buffer.alloc(MENTOR_CV_MAX_BYTES + 1),
      Buffer.from("<html>"),
      Buffer.from("%PDF-not-valid"),
    ]) {
      await expect(
        validateMentorCv({
          buffer,
          mimetype: "application/pdf",
          originalname: "cv.pdf",
        }),
      ).rejects.toThrow();
    }
  });
  it("validates filters, rating and unsafe professional links", () => {
    expect(mentorSearchSchema.safeParse({ page: 0 }).success).toBe(false);
    expect(mentorSearchSchema.safeParse({ pageSize: 1000 }).success).toBe(
      false,
    );
    expect(mentorSearchSchema.safeParse({ status: "invented" }).success).toBe(
      false,
    );
    expect(
      mentorTriageSchema.safeParse({
        shortlisted: true,
        rating: 6,
        internalNote: "",
      }).success,
    ).toBe(false);
    expect(
      createMentorApplicationSchema.shape.link.safeParse("javascript:alert(1)")
        .success,
    ).toBe(false);
    expect(
      createMentorApplicationSchema.shape.link.safeParse("https://example.com")
        .success,
    ).toBe(true);
  });
});
