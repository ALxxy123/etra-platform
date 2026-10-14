import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  readExternalWorkbook,
  suggestedSheetIndex,
} from "./externalExcelWorkbook";
import { mapExternalRows } from "./externalAudienceImport";

describe("namespace-prefixed Excel workbooks", () => {
  it("reads valid x: workbook/worksheet XML and selects the contact sheet over a summary", async () => {
    const buffer = readFileSync(
      new URL(
        "../../../e2e/fixtures/external-audience-prefixed.xlsx",
        import.meta.url,
      ),
    );
    const sheets = await readExternalWorkbook(new Uint8Array(buffer).buffer);
    expect(sheets.map((sheet) => sheet.name)).toEqual(["ملخص", "جهات الاتصال"]);
    expect(suggestedSheetIndex(sheets)).toBe(1);
    expect(mapExternalRows(sheets[1]!.rows, 1, 0)).toEqual({
      recipients: [
        { email: "sara@example.com", fullName: "سارة" },
        { email: "noura@example.com", fullName: "نورة" },
      ],
      issues: [
        { row: 3, reason: "عنوان مكرر" },
        { row: 4, reason: "بريد غير صالح" },
      ],
    });
  });
});
