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

type GoalTerm = { token: string; word: string };

/**
 * كل كلمة بصيغتين: المُطبَّعة للمطابقة، والأصلية للعرض. سبب الترشيح كان يعرض
 * الصيغة المطبَّعة («يتناول البنيه والتحتيه») فيقرأ الزائر كلماته مشوّهة.
 */
function goalTerms(goal: string): GoalTerm[] {
  return goal
    .trim()
    .split(/\s+/)
    .map((word) => ({ word, token: normalizeArabic(word).trim() }))
    .filter(
      ({ token }) =>
        token.length >= 2 && !token.includes(" ") && !IGNORED_WORDS.has(token),
    );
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
 * مقترحات الموضوع من عناوين المعسكرات المفتوحة للتسجيل فعلاً.
 *
 * حقل «ما الذي تريد تعلّمه؟» نصّ حرّ، والمطابقة صارمة: من يكتب «برمجة» ولا
 * معسكر برمجة منشور يصل إلى «لا تطابق». المقترحات تُريه ما في الكتالوج اليوم
 * بدل مثال ثابت قد لا يطابق شيئاً. «معسكر إترا لتصميم الشبكات» ⇐ «تصميم الشبكات».
 */
export function topicSuggestions(rows: Bootcamp[], limit = 6): string[] {
  const topics = new Set<string>();
  for (const row of rows) {
    if (!row.enrollmentOpen) continue;
    let topic = row.course.title
      .trim()
      .replace(/^معسكر\s+/u, "")
      .replace(/^إترا\s+/u, "");
    // لام الجرّ الملتصقة: «للبنية» ⇐ «البنية»، «لتصميم» ⇐ «تصميم».
    if (topic.startsWith("لل")) topic = `ال${topic.slice(2)}`;
    else if (/^ل\p{L}/u.test(topic)) topic = topic.slice(1);
    if (topic.length >= 2) topics.add(topic);
    if (topics.size >= limit) break;
  }
  return [...topics];
}

/**
 * سؤال المدة لا يُطرح إلا إن عرف الكتالوج مدةً واحدة على الأقل: معسكر مدته
 * صفر لا يطابق «حتى ١٠ ساعات» أبداً، فسؤالٌ لا جواب له إلا «لا تطابق» فخّ.
 */
export function hasKnownDuration(rows: Bootcamp[]): boolean {
  return rows.some(
    (row) =>
      row.enrollmentOpen &&
      Number.isFinite(row.course.durationMinutes) &&
      row.course.durationMinutes > 0,
  );
}

/**
 * توصيات من الكتالوج المنشور وحده. لا تستنتج مهارات أو إتاحة غير موجودة في
 * الاستجابة، ولذلك تكون المطابقة الصارمة أفضل من اقتراح وهمي عند غياب نتيجة.
 */
export function recommendProgrammes(
  rows: Bootcamp[],
  preferences: ProgrammePreferences,
): ProgrammeRecommendation[] {
  const terms = goalTerms(preferences.goal);
  if (terms.length === 0) return [];

  return rows
    .filter((row) => row.enrollmentOpen)
    .map((bootcamp) => {
      const text = searchableText(bootcamp);
      const title = normalizeArabic(bootcamp.course.title);
      const matching = terms.filter(({ token }) => text.includes(token));
      if (matching.length === 0) return null;
      const matchingTokens = matching.map(({ token }) => token);
      if (!canonicalLevels(bootcamp.course.level).includes(preferences.level)) {
        return null;
      }
      if (
        !durationMatches(bootcamp.course.durationMinutes, preferences.duration)
      ) {
        return null;
      }

      const reasons = [
        `يتناول «${matching.slice(0, 2).map(({ word }) => word).join(" ")}»`,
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
