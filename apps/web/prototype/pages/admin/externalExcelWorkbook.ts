export type ExternalImportSheet = { name: string; rows: string[][] };

export function emailColumnIndex(headers: string[]): number {
  return headers.findIndex((value) =>
    /email|e-mail|إيميل|ايميل|البريد/i.test(value),
  );
}

export function suggestedSheetIndex(sheets: ExternalImportSheet[]): number {
  const index = sheets.findIndex(
    (sheet) => emailColumnIndex(sheet.rows[0] ?? []) >= 0,
  );
  return index < 0 ? 0 : index;
}

/** قارئ XML يدعم بادئات namespaces القياسية؛ لا يُنفّذ صيغ الملف. */
export async function readExternalWorkbook(
  input: ArrayBuffer,
): Promise<ExternalImportSheet[]> {
  const { default: readExcel } = await import("read-excel-file/universal");
  const sheets = await readExcel(input);
  return sheets.map((sheet) => ({
    name: sheet.sheet,
    rows: sheet.data.map((row) =>
      row.map((cell) => {
        if (cell == null) return "";
        if (
          typeof cell === "string" ||
          typeof cell === "number" ||
          typeof cell === "boolean"
        )
          return String(cell);
        return "";
      }),
    ),
  }));
}
