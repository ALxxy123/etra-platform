import './CampCard.css'

/**
 * هيكل تحميل مطابق لشكل `CampCard`.
 *
 * غرضه أن يحجز المساحة نفسها قبل وصول البيانات، فلا يقفز التخطيط حين تصل.
 * ولهذا يعيش بجوار البطاقة لا في الصفحة: أي تغيير في نسبة الصورة أو حشو
 * الجسم يجب أن ينعكس هنا، وملفّان متباعدان ينفصلان بصمت.
 *
 * `aria-hidden` على العناصر: هيكل رمادي لا معنى له منطوقاً، والحالة تُعلن
 * مرّة واحدة من الحاوية بـ`aria-busy`.
 */
export function CampCardSkeleton() {
  return (
    <div className="camp-card-skeleton" aria-hidden>
      <div className="camp-card-skeleton__media" />
      <div className="camp-card-skeleton__body">
        <div className="camp-card-skeleton__line camp-card-skeleton__line--short" />
        <div className="camp-card-skeleton__line camp-card-skeleton__line--title" />
        <div className="camp-card-skeleton__line" />
      </div>
    </div>
  )
}

/** شبكة هياكل بعدد يقارب ما يُعرض عادةً. */
export function CampGridSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="camp-grid" aria-busy="true" aria-live="polite">
      <span className="visually-hidden">جارٍ تحميل المعسكرات</span>
      {Array.from({ length: count }, (_, index) => (
        <CampCardSkeleton key={index} />
      ))}
    </div>
  )
}
