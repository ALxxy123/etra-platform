import { useMemo, useRef, useState } from "react";
import type { Workbook } from "exceljs";
import { Button } from "../../components/Button/Button";
import { SelectField } from "../../components/InputField/InputField";
import {
  mapExternalRows,
  type ExternalRecipient,
} from "./externalAudienceImport";

async function excel() {
  const excelModule = await import("exceljs");
  return excelModule.default ?? excelModule;
}

export function ExternalAudienceImporter({
  recipients,
  onChange,
}: {
  recipients: ExternalRecipient[];
  onChange: (rows: ExternalRecipient[]) => void;
}) {
  const [workbook, setWorkbook] = useState<Workbook | null>(null);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [emailColumn, setEmailColumn] = useState(-1);
  const [nameColumn, setNameColumn] = useState(-1);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const rows = useMemo(() => {
    const sheet = workbook?.worksheets[sheetIndex];
    if (!sheet) return [];
    if (sheet.rowCount > 2001 || sheet.columnCount > 100) return null;
    const values: string[][] = [];
    for (let i = 1; i <= sheet.rowCount; i++) {
      const row: string[] = [];
      for (let j = 1; j <= sheet.columnCount; j++) {
        const cell = sheet.getRow(i).getCell(j);
        // لا تُنفّذ الصيغ ولا تُستخدم نتائجها في عناوين البريد.
        row.push(cell.formula ? "" : cell.text);
      }
      values.push(row);
    }
    return values;
  }, [workbook, sheetIndex]);
  const preview = useMemo(() => {
    if (!rows || emailColumn < 0) return null;
    try {
      return mapExternalRows(rows, emailColumn, nameColumn);
    } catch {
      return null;
    }
  }, [rows, emailColumn, nameColumn]);

  function guess(sheet: Workbook["worksheets"][number]) {
    const headers = Array.from(
      { length: Math.min(sheet.columnCount, 100) },
      (_, i) =>
        sheet
          .getRow(1)
          .getCell(i + 1)
          .text.trim(),
    );
    setEmailColumn(
      headers.findIndex((value) =>
        /email|e-mail|إيميل|ايميل|البريد/i.test(value),
      ),
    );
    setNameColumn(headers.findIndex((value) => /name|اسم/i.test(value)));
  }

  async function load(file: File) {
    setBusy(true);
    setError("");
    setWorkbook(null);
    try {
      if (!file.name.toLowerCase().endsWith(".xlsx"))
        throw new Error("استخدم ملف Excel بصيغة .xlsx.");
      if (file.size > 2 * 1024 * 1024)
        throw new Error("حجم الملف يجب ألا يتجاوز ٢ ميجابايت.");
      const Excel = await excel();
      const book = new Excel.Workbook();
      await book.xlsx.load(await file.arrayBuffer());
      if (!book.worksheets.length)
        throw new Error("الملف لا يحتوي على أوراق بيانات.");
      setWorkbook(book);
      setSheetIndex(0);
      setFileName(file.name);
      guess(book.worksheets[0]!);
    } catch (err) {
      setError(err instanceof Error ? err.message : "تعذّر قراءة الملف.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function template() {
    setBusy(true);
    setError("");
    try {
      const Excel = await excel();
      const book = new Excel.Workbook();
      const sheet = book.addWorksheet("المستلمون");
      sheet.addRow(["الاسم", "البريد الإلكتروني"]);
      sheet.getColumn(1).width = 30;
      sheet.getColumn(2).width = 40;
      sheet.getRow(1).font = { bold: true };
      const buffer = await book.xlsx.writeBuffer();
      const url = URL.createObjectURL(
        new Blob([new Uint8Array(buffer)], {
          type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = "etra-marketing-audience.xlsx";
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setError("تعذّر تحميل القالب؛ حاول مجدداً.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ann-import">
      <p>
        استورد أسماء وإيميلات أشخاص غير مسجلين. أول صف للعناوين، والحد ٢٬٠٠٠ صف.
        تُستبعد العناوين المسجّلة ومن أوقفوا البريد تلقائياً.
      </p>
      <div className="ann-import__actions">
        <Button
          variant="secondary"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
        >
          {busy ? "جارٍ القراءة…" : "رفع ملف Excel"}
        </Button>
        <Button variant="ghost" disabled={busy} onClick={() => void template()}>
          تحميل قالب Excel
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".xlsx"
          hidden
          aria-label="ملف Excel للمستلمين"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void load(file);
          }}
        />
      </div>
      {error && (
        <p role="alert" className="ann-alert ann-alert--error">
          {error}
        </p>
      )}
      {workbook && (
        <>
          <p>
            {fileName} — رفع الملف لا يرسل أي بريد؛ راجع البيانات ثم اعتمد
            القائمة.
          </p>
          <SelectField
            label="ورقة البيانات"
            value={sheetIndex}
            onChange={(e) => {
              const index = Number(e.target.value);
              setSheetIndex(index);
              guess(workbook.worksheets[index]!);
            }}
          >
            {workbook.worksheets.map((sheet, i) => (
              <option key={sheet.id} value={i}>
                {sheet.name}
              </option>
            ))}
          </SelectField>
          {!rows ? (
            <p role="alert">الورقة تتجاوز ٢٬٠٠٠ صف بيانات أو ١٠٠ عمود.</p>
          ) : (
            <>
              <div className="ann-two-fields">
                <SelectField
                  label="عمود البريد الإلكتروني"
                  value={emailColumn}
                  onChange={(e) => setEmailColumn(Number(e.target.value))}
                >
                  <option value={-1}>اختر العمود</option>
                  {(rows[0] ?? []).map((header, i) => (
                    <option key={i} value={i}>
                      {header || `عمود ${i + 1}`}
                    </option>
                  ))}
                </SelectField>
                <SelectField
                  label="عمود الاسم (اختياري)"
                  value={nameColumn}
                  onChange={(e) => setNameColumn(Number(e.target.value))}
                >
                  <option value={-1}>بدون اسم</option>
                  {(rows[0] ?? []).map((header, i) => (
                    <option key={i} value={i}>
                      {header || `عمود ${i + 1}`}
                    </option>
                  ))}
                </SelectField>
              </div>
              {emailColumn >= 0 && emailColumn === nameColumn && (
                <p role="alert">اختر عموداً مختلفاً للاسم.</p>
              )}
              {preview && (
                <>
                  <p role="status">
                    {preview.recipients.length} عنوان صالح ·{" "}
                    {preview.issues.length} صف مستبعد
                  </p>
                  <RecipientTable rows={preview.recipients} />
                  {preview.issues.length > 0 && (
                    <details>
                      <summary>عرض أسباب الاستبعاد</summary>
                      <ul>
                        {preview.issues.slice(0, 100).map((issue) => (
                          <li key={issue.row}>
                            صف {issue.row}: {issue.reason}
                          </li>
                        ))}
                      </ul>
                      {preview.issues.length > 100 && <p>يُعرض أول ١٠٠ خطأ.</p>}
                    </details>
                  )}
                  <Button
                    disabled={busy || !preview.recipients.length}
                    onClick={() => {
                      onChange(preview.recipients);
                      setWorkbook(null);
                    }}
                  >
                    اعتماد القائمة واستبدال القائمة الحالية
                  </Button>
                </>
              )}
            </>
          )}
        </>
      )}
      <p role="status">القائمة المعتمدة: {recipients.length} مستلم</p>
      {recipients.length > 0 && (
        <>
          <RecipientTable rows={recipients} />
          <Button variant="ghost" onClick={() => onChange([])}>
            مسح قائمة المستلمين
          </Button>
        </>
      )}
      <small>
        الإرسال يتم من زر إرسال الإعلان بعد المعاينة والتأكيد. كل رسالة تحتوي
        على رابط إلغاء الاشتراك.
      </small>
    </div>
  );
}

function RecipientTable({ rows }: { rows: ExternalRecipient[] }) {
  return (
    <div className="ann-import__table">
      <table>
        <caption>معاينة أول ١٠ مستلمين من {rows.length}</caption>
        <thead>
          <tr>
            <th>الاسم</th>
            <th>البريد الإلكتروني</th>
          </tr>
        </thead>
        <tbody>
          {rows.slice(0, 10).map((row) => (
            <tr key={row.email}>
              <td>{row.fullName || "—"}</td>
              <td dir="ltr">{row.email}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
