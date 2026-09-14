import { Check, CircleCheck } from "lucide-react";
import {
  groupBlocks,
  type BlockGroup,
  type DescriptionSection,
} from "./descriptionSections";

/**
 * أقسام وصف المعسكر بعد قراءة بنيتها. كل نصّ هنا نصّ React عادي — لا HTML
 * من المستخدم يصل الصفحة.
 */
export function BootcampDescriptionSections({
  sections,
  firstId,
}: {
  sections: readonly DescriptionSection[];
  /** مرساة التنقّل «عن المعسكر» على أوّل قسم معروض. */
  firstId?: string;
}) {
  return (
    <>
      {sections.map((section, index) => {
        const headingId = index === 0 ? firstId : undefined;
        const title = section.title ?? "عن المعسكر";
        const groups = groupBlocks(section.blocks);
        const isLearn = groups.some(
          (group) => group.kind === "topic" && group.items.length >= 2,
        );
        return (
          <section
            key={`${title}-${index}`}
            className={`bp-section${isLearn ? " bp-section--learn" : ""}`}
            aria-labelledby={headingId}
          >
            <h2 id={headingId}>{title}</h2>
            {groups.map((group, groupIndex) => (
              <Group
                key={groupIndex}
                group={group}
                lead={section.title === null && groupIndex === 0}
              />
            ))}
          </section>
        );
      })}
    </>
  );
}

function Group({ group, lead }: { group: BlockGroup; lead: boolean }) {
  switch (group.kind) {
    case "paragraph":
      return (
        <div className={`bp-prose${lead ? " bp-prose--lead" : ""}`}>
          {group.items.map((item, i) => (
            <p key={i}>{item.text}</p>
          ))}
        </div>
      );
    case "topic":
      return group.items.length >= 2 ? (
        <ul className="bp-topics">
          {group.items.map((item, i) => (
            <li key={i}>
              <CircleCheck aria-hidden size={20} strokeWidth={1.8} />
              <div>
                <h3>{item.title}</h3>
                {item.text ? <p>{item.text}</p> : null}
              </div>
            </li>
          ))}
        </ul>
      ) : (
        group.items.map((item, i) => (
          <div className="bp-note" key={i}>
            <h3>{item.title}</h3>
            {item.text ? <p>{item.text}</p> : null}
          </div>
        ))
      );
    case "fact":
      return (
        <dl className="bp-kv">
          {group.items.map((item, i) => (
            <div key={i}>
              <dt>{item.label}</dt>
              <dd>{item.value}</dd>
            </div>
          ))}
        </dl>
      );
    case "check":
      return (
        <ul className="bp-checks">
          {group.items.map((item, i) => (
            <li key={i}>
              <span className="bp-checks__mark" aria-hidden>
                <Check size={14} strokeWidth={2.6} />
              </span>
              <span>{item.text}</span>
            </li>
          ))}
        </ul>
      );
    case "bullet":
      return (
        <ul className="bp-bullets">
          {group.items.map((item, i) => (
            <li key={i}>{item.text}</li>
          ))}
        </ul>
      );
  }
}
