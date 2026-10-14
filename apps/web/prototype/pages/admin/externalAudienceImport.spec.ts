import { describe, expect, it } from "vitest";
import { mapExternalRows } from "./externalAudienceImport";

describe("Excel audience import", () => {
  it("normalizes email, preserves Arabic names, rejects invalid rows and duplicates", () => {
    const result = mapExternalRows(
      [
        ["الاسم", "البريد"],
        [" سارة ", " SARA@example.com "],
        ["مكرر", "sara@example.com"],
        ["خالد", "bad"],
        ["", "valid@example.com"],
        ["", ""],
      ],
      1,
      0,
    );
    expect(result.recipients).toEqual([
      { email: "sara@example.com", fullName: "سارة" },
      { email: "valid@example.com", fullName: "" },
    ]);
    expect(result.issues).toEqual([
      { row: 3, reason: "عنوان مكرر" },
      { row: 4, reason: "بريد غير صالح" },
    ]);
  });
  it("requires distinct column mapping and caps imported rows", () => {
    expect(() => mapExternalRows([["Name", "Email"]], 0, 0)).toThrow();
    expect(() =>
      mapExternalRows(
        Array.from({ length: 2002 }, () => ["a@example.com"]),
        0,
        -1,
      ),
    ).toThrow();
  });
});
