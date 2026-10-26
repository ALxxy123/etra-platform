/* Local-only SQLite preview. No LMS token, credentials, network query or grade. */
importScripts("/labs/sql-wasm.js");
self.onmessage = async ({ data }) => {
  let db, stmt;
  try {
    if (
      typeof data.schema !== "string" ||
      data.schema.length > 128000 ||
      typeof data.query !== "string" ||
      data.query.length > 8000
    )
      throw new Error("مدخل معاينة غير صالح");
    const query = data.query.replace(/^\s*(?:--[^\n]*(?:\n|$)\s*)*/, "");
    if (!/^(SELECT|WITH)\b/i.test(query))
      throw new Error("المعاينة تدعم SELECT أو WITH فقط");
    const SQL = await initSqlJs({ locateFile: () => "/labs/sql-wasm.wasm" });
    db = new SQL.Database();
    db.exec(data.schema);
    db.exec("PRAGMA query_only=ON");
    stmt = db.prepare(query);
    const columns = stmt.getColumnNames(),
      rows = [];
    while (rows.length < 201 && stmt.step())
      rows.push(
        stmt.get().map((v) => (v instanceof Uint8Array ? "[BLOB]" : v)),
      );
    self.postMessage({
      columns,
      rows: rows.slice(0, 200),
      truncated: rows.length > 200,
    });
  } catch (e) {
    self.postMessage({ error: e instanceof Error ? e.message : "SQL failed" });
  } finally {
    stmt?.free();
    db?.close();
  }
};
