import type { Bootcamp } from "./bootcamps";
import { normalizeArabic } from "./bootcampFilters";
import { formatArNumber } from "./formatAr";

export type ProgrammeDuration = "SHORT" | "MEDIUM" | "ANY";

export type ProgrammePreferences = {
  goal: string;
  level: string;
  duration: ProgrammeDuration;
};

export type ProgrammeRecommendation = {
  bootcamp: Bootcamp;
  reasons: string[];
  score: number;
};

const IGNORED_WORDS = new Set([
  "اريد",
  "ان",
  "تعلم",
  "اتعلم",
  "في",
  "من",
  "على",
  "عن",
  "مجال",
  "مسار",
  "معسكر",
]);

function goalTokens(goal: string): string[] {
  return normalizeArabic(goal)
    .split(" ")
    .filter((word) => word.length >= 2 && !IGNORED_WORDS.has(word));
}

function searchableText(bootcamp: Bootcamp): string {
  return normalizeArabic(
    [
      bootcamp.course.title,
      bootcamp.course.shortDescription ?? "",
      bootcamp.course.description ?? "",
      ...(bootcamp.course.features ?? []),
    ].join(" "),
  );
}

function durationMatches(minutes: number, preference: ProgrammeDuration) {
  if (preference === "ANY") return true;
  if (!Number.isFinite(minutes) || minutes <= 0) return false;
  if (preference === "SHORT") return minutes <= 600;
  return minutes > 600 && minutes <= 1800;
}

const LEVEL_LABELS: Record<string, string> = {
  BEGINNER: "مبتدئ",
  INTERMEDIATE: "متوسط",
  ADVANCED: "متقدم",
};

function canonicalLevels(value: string): string[] {
  const normalized = normalizeArabic(value).replace(/\s+/g, " ");
  const aliases: Record<string, string[]> = {
    beginner: ["BEGINNER"],
    مبتدي: ["BEGINNER"],
    intermediate: ["INTERMEDIATE"],
    متوسط: ["INTERMEDIATE"],
    advanced: ["ADVANCED"],
    متقدم: ["ADVANCED"],
    "مبتدي الي متوسط": ["BEGINNER", "INTERMEDIATE"],
  };
  return aliases[normalized.toLowerCase()] ?? [];
}

function formatKnownDuration(minutes: number): string | null {
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const wholeMinutes = Math.round(minutes);
  const hours = Math.floor(wholeMinutes / 60);
  const remainder = wholeMinutes % 60;
  const parts: string[] = [];
  if (hours === 1) parts.push("ساعة واحدة");
  else if (hours === 2) parts.push("ساعتان");
  else if (hours > 0)
    parts.push(`${formatArNumber(hours)} ${hours <= 10 ? "ساعات" : "ساعة"}`);
  if (remainder === 1) parts.push("دقيقة واحدة");
  else if (remainder === 2) parts.push("دقيقتان");
  else if (remainder > 0) parts.push(`${formatArNumber(remainder)} دقيقة`);
  return parts.join(" و");
}

/**
 * توصيات من الكتالوج المنشور وحده. لا تستنتج مهارات أو إتاحة غير موجودة في
 * الاستجابة، ولذلك تكون المطابقة الصارمة أفضل من اقتراح وهمي عند غياب نتيجة.
 */
export function recommendProgrammes(
  rows: Bootcamp[],
  preferences: ProgrammePreferences,
): ProgrammeRecommendation[] {
  const tokens = goalTokens(preferences.goal);
  if (tokens.length === 0) return [];

  return rows
    .filter((row) => row.enrollmentOpen)
    .map((bootcamp) => {
      const text = searchableText(bootcamp);
      const title = normalizeArabic(bootcamp.course.title);
      const matchingTokens = tokens.filter((token) => text.includes(token));
      if (matchingTokens.length === 0) return null;
      if (!canonicalLevels(bootcamp.course.level).includes(preferences.level)) {
        return null;
      }
      if (
        !durationMatches(bootcamp.course.durationMinutes, preferences.duration)
      ) {
        return null;
      }

      const reasons = [
        `يتناول ${matchingTokens.slice(0, 2).join(" و")}`,
        `مصنّف في الكتالوج لمستوى ${LEVEL_LABELS[bootcamp.course.level] ?? bootcamp.course.level}`,
      ];
      if (preferences.duration !== "ANY") {
        const knownDuration = formatKnownDuration(
          bootcamp.course.durationMinutes,
        );
        if (knownDuration) {
          reasons.push(`مدته الإجمالية المسجّلة ${knownDuration}`);
        }
      }

      return {
        bootcamp,
        reasons,
        score:
          matchingTokens.length * 10 +
          matchingTokens.filter((token) => title.includes(token)).length * 2 +
          (title.includes(normalizeArabic(preferences.goal)) ? 5 : 0) -
          (Number.isFinite(bootcamp.course.durationMinutes) &&
          bootcamp.course.durationMinutes > 0
            ? bootcamp.course.durationMinutes
            : 0) /
            10_000,
      };
    })
    .filter((result): result is ProgrammeRecommendation => result !== null)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
}
