import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { day01Illustrations, getDay01Illustration } from "./illustrations";

describe("Day 01 illustration manifest", () => {
  it("maps every slide to one unique local SVG", () => {
    expect(day01Illustrations).toHaveLength(28);
    expect(day01Illustrations.map((item) => item.slide)).toEqual(
      Array.from({ length: 28 }, (_, index) => index + 1),
    );
    expect(new Set(day01Illustrations.map((item) => item.src)).size).toBe(28);
    expect(
      day01Illustrations.every((item) =>
        item.src.startsWith("/illustrations/day-01/"),
      ),
    ).toBe(true);
    expect(day01Illustrations.every((item) => item.src.endsWith(".svg"))).toBe(
      true,
    );
  });

  it("provides meaningful Arabic alt text and a supported motion", () => {
    expect(
      day01Illustrations.every((item) => item.alt.trim().length >= 8),
    ).toBe(true);
    expect(day01Illustrations.every((item) => /[\u0600-\u06ff]/.test(item.alt))).toBe(
      true,
    );
    expect(new Set(day01Illustrations.map((item) => item.alt)).size).toBe(28);
    expect(
      day01Illustrations.every((item) =>
        ["float", "drift", "pulse", "none"].includes(item.motion),
      ),
    ).toBe(true);
  });

  it("stores every declared SVG in the public directory", () => {
    for (const item of day01Illustrations) {
      const filePath = resolve(
        process.cwd(),
        "apps/web/public",
        item.src.slice(1),
      );
      expect(existsSync(filePath), item.src).toBe(true);
    }
  });

  it("keeps every local SVG inert and free of external references", () => {
    for (const item of day01Illustrations) {
      const filePath = resolve(process.cwd(), "apps/web/public", item.src.slice(1));
      const svg = readFileSync(filePath, "utf8");

      expect(svg, item.src).not.toMatch(/<script\b/i);
      expect(svg, item.src).not.toMatch(/\son[a-z]+\s*=/i);
      expect(svg, item.src).not.toMatch(/<foreignObject\b/i);
      expect(svg, item.src).not.toMatch(/<!DOCTYPE/i);
      expect(svg, item.src).not.toMatch(/<!ENTITY/i);

      for (const match of svg.matchAll(/(?:href|xlink:href|src)\s*=\s*["']([^"']+)["']/gi)) {
        expect(match[1], `${item.src}: external reference`).toMatch(/^#/);
      }
      for (const match of svg.matchAll(/url\(\s*["']?([^)'"\s]+)["']?\s*\)/gi)) {
        expect(match[1], `${item.src}: external url()`).toMatch(/^#/);
      }
    }
  });

  it("returns the requested slide and rejects an invalid number", () => {
    expect(getDay01Illustration(15).slide).toBe(15);
    expect(() => getDay01Illustration(0)).toThrow(
      "Missing Day 01 illustration for slide 0",
    );
  });
});
