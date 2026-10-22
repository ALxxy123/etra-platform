import { describe, expect, it } from "vitest";
import type { Bootcamp } from "../../lib/bootcamps";
import { showcaseBootcamps } from "./homeCopy";

function bootcamp(
  id: string,
  options: { open?: boolean; cover?: string | null } = {},
): Bootcamp {
  return {
    state: "AVAILABLE",
    enrollmentOpen: options.open ?? true,
    closedReason: null,
    seatsLeft: null,
    seatsTaken: 0,
    refundable: true,
    mentor: null,
    course: {
      id,
      title: `معسكر ${id}`,
      slug: id,
      shortDescription: null,
      description: null,
      thumbnailUrl: options.cover ?? null,
      price: 100,
      compareAtPrice: null,
      isFree: false,
      level: "BEGINNER",
      durationMinutes: 0,
      startsAt: null,
      endsAt: null,
      seats: null,
    },
  } as Bootcamp;
}

describe("showcaseBootcamps", () => {
  it("prefers open bootcamps with an uploaded poster, keeping server order on ties", () => {
    const rows = [
      bootcamp("closed", { open: false, cover: "https://files.etra.sa/a.webp" }),
      bootcamp("curated"),
      bootcamp("poster-1", { cover: "https://files.etra.sa/b.webp" }),
      bootcamp("poster-2", { cover: "https://files.etra.sa/c.webp" }),
    ];
    expect(showcaseBootcamps(rows).map((row) => row.course.id)).toEqual([
      "poster-1",
      "poster-2",
      "curated",
    ]);
  });

  it("never invents covers when the catalogue is short", () => {
    expect(showcaseBootcamps([bootcamp("only")])).toHaveLength(1);
    expect(showcaseBootcamps([])).toEqual([]);
  });
});

/*
 * عقد الخادم والواجهة: الخادم يحقن preload لغلافَي الهيرو الأماميين
 * (`apps/api/src/config/home-preload.ts`) ويجب أن يختار البطاقات التي تختارها
 * `showcaseBootcamps` نفسها بالترتيب نفسه، وإلا حُمِّلت صورة لا تُعرض.
 */
describe("server hero preload contract", () => {
  it("picks the same covers, in the same order, as showcaseBootcamps", async () => {
    const { heroCovers } = await import("../../../../api/src/config/home-preload");
    const catalogue = [
      bootcamp("closed-with-cover", { open: false, cover: "https://files.etra.sa/closed.webp" }),
      bootcamp("open-no-cover", { open: true }),
      bootcamp("open-b", { open: true, cover: "https://files.etra.sa/b.webp" }),
      bootcamp("open-a", { open: true, cover: "https://files.etra.sa/a.webp" }),
      bootcamp("open-c", { open: true, cover: "https://files.etra.sa/c.webp" }),
    ];
    const fromClient = showcaseBootcamps(catalogue).map((row) => row.course.thumbnailUrl ?? null);
    expect(heroCovers(catalogue)).toEqual(fromClient);
  });
});
