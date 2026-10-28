import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";
const require = createRequire(resolve("apps/web/package.json"));
async function query(sql: string) {
  let result: unknown;
  const self: {
    onmessage?: (e: {
      data: { schema: string; query: string };
    }) => Promise<void>;
    postMessage: (v: unknown) => void;
  } = {
    postMessage: (v) => {
      result = v;
    },
  };
  runInNewContext(
    readFileSync(resolve("apps/web/public/labs/sql-worker.js"), "utf8"),
    {
      self,
      importScripts: () => {},
      initSqlJs: () =>
        require("sql.js")({
          locateFile: (f: string) =>
            resolve("apps/web/node_modules/sql.js/dist", f),
        }),
      Error,
      Uint8Array,
    },
  );
  await self.onmessage!({
    data: {
      schema:
        "CREATE TABLE sales(region TEXT,revenue INTEGER);INSERT INTO sales VALUES('Riyadh',200),('Riyadh',240),('Jeddah',200);",
      query: sql,
    },
  });
  return result as {
    rows: unknown[][];
    columns: string[];
    error?: string;
    truncated: boolean;
  };
}
describe("Local bounded SQLite lab preview", () => {
  it("runs real aggregations on a fresh isolated training database", async () => {
    const r = await query(
      "SELECT region, SUM(revenue) AS total FROM sales GROUP BY region ORDER BY total DESC;",
    );
    expect(r.columns).toEqual(["region", "total"]);
    expect(r.rows).toEqual([
      ["Riyadh", 440],
      ["Jeddah", 200],
    ]);
  });
  it("rejects write statements and limits result rows", async () => {
    expect((await query("DROP TABLE sales")).error).toBeTruthy();
    expect(
      (await query("WITH x AS (SELECT 1) DELETE FROM sales RETURNING region"))
        .error,
    ).toBeTruthy();
    const r = await query(
      "WITH RECURSIVE x(n) AS (SELECT 1 UNION ALL SELECT n+1 FROM x WHERE n<1000) SELECT n FROM x",
    );
    expect(r.rows.length).toBe(200);
    expect(r.truncated).toBe(true);
  });
});
