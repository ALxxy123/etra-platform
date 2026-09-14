import React, { type CSSProperties } from "react";

export type EditorialMentor = {
  id: string;
  fullName: string;
  avatarUrl: string | null;
  bio: string | null;
};

type MentorRailProps = {
  mentors: readonly EditorialMentor[];
};

type MentorRailStyle = CSSProperties & {
  "--mentor-rail-duration": string;
};

function mentorInitials(fullName: string) {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((part) => part[0])
      .join("") || "إ"
  );
}

const trimSentence = (text: string) => text.trim().replace(/[.。]+$/u, "").trim();

/**
 * النبذة تُكتب «الدور | المجالات»: «محلل بيانات | Python، SQL، Power BI».
 * كانت تُعرض سطراً رمادياً واحداً فيضيع الدور بين الأدوات. نفصلها: الدور
 * سطرٌ بارز، والمجالات رقائق تُمسح بالعين. نبذةٌ بلا «|» تبقى دوراً كاملاً
 * كما كُتبت — لا نخمّن تقسيماً لم يقصده كاتبها.
 */
export function splitMentorBio(bio: string | null): {
  role: string | null;
  focus: string[];
} {
  const text = bio?.trim();
  if (!text) return { role: null, focus: [] };
  const [role = "", ...rest] = text.split("|");
  if (rest.length === 0) return { role: trimSentence(text), focus: [] };
  return {
    role: trimSentence(role) || null,
    focus: rest
      .join("|")
      .split(/[،,|]/u)
      .map(trimSentence)
      .filter(Boolean),
  };
}

function MentorCard({ mentor }: { mentor: EditorialMentor }) {
  const { role, focus } = splitMentorBio(mentor.bio);
  return (
    <article className="editorial-mentor-card">
      {mentor.avatarUrl ? (
        // قد تأتي الصورة من رفع الأدمن أو من أصل محلي؛ أبعادها ثابتة هنا ولا
        // نمرّر المصدر الديناميكي عبر مُحسّن Next كي لا يتطلّب نطاقات إضافية.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          className="editorial-mentor-card__photo"
          src={mentor.avatarUrl}
          alt={mentor.fullName}
          loading="lazy"
          decoding="async"
          width={112}
          height={112}
        />
      ) : (
        <span className="editorial-mentor-card__initials" aria-hidden>
          {mentorInitials(mentor.fullName)}
        </span>
      )}
      <h3>{mentor.fullName}</h3>
      {role ? <p className="editorial-mentor-card__role">{role}</p> : null}
      {focus.length > 0 ? (
        <ul className="editorial-mentor-card__focus" aria-label={`مجالات ${mentor.fullName}`}>
          {focus.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

export function MentorRail({ mentors }: MentorRailProps) {
  const animated = mentors.length > 1;
  const style: MentorRailStyle = {
    "--mentor-rail-duration": `${Math.max(mentors.length * 8, 32)}s`,
  };

  const renderGroup = (copy: "source" | "duplicate") => (
    <div
      className="editorial-mentors__group"
      data-mentor-copy={copy}
      aria-hidden={copy === "duplicate" ? true : undefined}
    >
      {mentors.map((mentor) => (
        <MentorCard key={`${copy}-${mentor.id}`} mentor={mentor} />
      ))}
    </div>
  );

  return (
    <div
      className={`editorial-mentors__viewport${
        animated ? "" : " editorial-mentors__viewport--static"
      }`}
      role={animated ? "region" : undefined}
      tabIndex={animated ? 0 : undefined}
      aria-label={
        animated ? "مرشدو إترا — يتوقف العرض عند التركيز" : undefined
      }
    >
      <div className="editorial-mentors__track" style={style}>
        {renderGroup("source")}
        {animated ? renderGroup("duplicate") : null}
      </div>
    </div>
  );
}
