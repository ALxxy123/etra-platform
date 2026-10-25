import { describe, expect, it } from "vitest";
import { databasePoolMax } from "./database-tls";
describe("pg pool size", () => {
  it("preserves driver defaults unless configured", () => {
    expect(databasePoolMax(undefined)).toBeUndefined();
    expect(databasePoolMax("")).toBeUndefined();
  });
  it("supports a single-connection test database without weakening TLS", () => {
    expect(databasePoolMax("1")).toBe(1);
    expect(databasePoolMax("50")).toBe(50);
  });
  it("rejects unsafe or malformed sizes", () => {
    for (const v of ["0", "51", "NaN", "1.5", "-1", "Infinity"])
      expect(() => databasePoolMax(v)).toThrow();
  });
});
