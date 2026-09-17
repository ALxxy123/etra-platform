import { useId, type FocusEventHandler, type MouseEventHandler } from "react";
import { Badge } from "../Badge/Badge";
import { Button } from "../Button/Button";
import { ProgressBar } from "../ProgressBar/ProgressBar";
import { Avatar } from "../Avatar/Avatar";
import { SaudiRiyalAmount } from "../SaudiRiyalAmount/SaudiRiyalAmount";
import { productPricing } from "../../lib/productPricing";
import "./CourseCard.css";

export type CourseCardProps = {
  id?: string;
  /** مجال المحتوى من التصنيفات. تُخفى الشارة حين لا يُسنده الأدمن. */
  domain?: string;
  title: string;
  summary?: string;
  /** اسم المرشد الحقيقي. يُخفى حين لا يكون للمنتج مرشد مسنَد. */
  instructor?: string;
  priceSar: number;
  /**
   * السعر قبل الخصم.
   *
   * كانت البطاقة تعرض السعر المخفَّض وحده وكأنّه السعر الكامل، فالأدمن الذي
   * يضبط «السعر قبل الخصم» لا يرى أثره في المتجر إطلاقاً — والزائر لا يعرف
   * أنّه أمام خصم.
   */
  compareAtPriceSar?: number | null;
  cta: string;
  /** When set, the CTA is a client-side link (avoids nesting interactive elements). */
  ctaTo?: string;
  /** زر تفاصيل (مثلاً فتح نافذة منبثقة) بجانب الإجراء الأساسي. */
  onDetailsClick?: () => void;
  /** إضافة للسلة أو شراء. */
  onAddToCart?: () => void;
  /** نص الزر الأساسي — الافتراضي «أضف للسلة». */
  primaryActionLabel?: string;
  /** مدة العرض (معسكر، ورشة، إلخ). */
  durationLabel?: string;
  thumbnail?: string;
  progress?: number;
  statusBadge?: string;
  isNew?: boolean;
  isExpanded?: boolean;
  isPinned?: boolean;
  onPointerEnter?: () => void;
  onPointerLeave?: () => void;
  onFocus?: () => void;
  onBlur?: FocusEventHandler<HTMLElement>;
  onCardClick?: MouseEventHandler<HTMLElement>;
  onToggle?: () => void;
};

export function CourseCard({
  id,
  domain,
  title,
  summary,
  instructor,
  priceSar,
  compareAtPriceSar,
  cta,
  ctaTo,
  onDetailsClick,
  onAddToCart,
  primaryActionLabel = "أضف للسلة",
  durationLabel,
  thumbnail,
  progress,
  statusBadge,
  isNew = false,
  isExpanded = false,
  isPinned = false,
  onPointerEnter,
  onPointerLeave,
  onFocus,
  onBlur,
  onCardClick,
  onToggle,
}: CourseCardProps) {
  const generatedId = useId();
  const cardId = id ?? generatedId.replace(/:/g, "");
  const detailsId = `course-card-${cardId}-details`;
  const pricing = productPricing({
    price: priceSar,
    compareAtPrice: compareAtPriceSar,
  });

  return (
    <article
      className={`etra-course-card${isExpanded ? " etra-course-card--expanded" : ""}${isPinned ? " etra-course-card--pinned" : ""}`}
      data-catalogue-card
      onPointerEnter={onPointerEnter}
      onPointerLeave={onPointerLeave}
      onFocus={onFocus}
      onBlur={onBlur}
      onClick={onCardClick}
    >
      <div className="etra-course-card__media">
        {thumbnail ? (
          <img className="etra-course-card__thumb" src={thumbnail} alt="" />
        ) : null}
        {domain ? (
          <div className="etra-course-card__tag">
            <Badge tone="brand">{domain}</Badge>
          </div>
        ) : null}
        {isNew ? <span className="etra-course-card__new">جديد</span> : null}
      </div>
      <div className="etra-course-card__body">
        {statusBadge ? <Badge tone="info">{statusBadge}</Badge> : null}
        <h3 className="etra-course-card__title">{title}</h3>
        {summary ? <p className="etra-course-card__summary">{summary}</p> : null}
        <div id={detailsId} className="etra-course-card__details">
          <div className="etra-course-card__facts">
            {durationLabel ? (
              <p className="etra-course-card__duration">{durationLabel}</p>
            ) : null}
            {instructor ? (
              <div className="etra-course-card__meta">
                <Avatar name={instructor} size="sm" />
                <span>{instructor}</span>
              </div>
            ) : null}
          </div>
          {progress !== undefined ? (
            <ProgressBar value={progress} label={`${progress}٪`} />
          ) : null}
          {onToggle ? (
            <button
              type="button"
              className="etra-course-card__expand"
              aria-expanded={isExpanded}
              aria-controls={detailsId}
              onClick={(event) => {
                event.stopPropagation();
                onToggle();
              }}
            >
              {isPinned ? "تصغير البطاقة" : "عرض البطاقة"}
            </button>
          ) : null}
          <div className="etra-course-card__footer">
          {/* السعران مصفوفان رأسياً: متجاورين يقرأهما البصر رقمين متنافسين. */}
          <span className="etra-course-card__price">
            {/* سعر منتج: الصفر هنا يعني «بلا مقابل» فعلاً، لا «لا مبيعات». */}
            <span className="etra-course-card__price-now">
              <SaudiRiyalAmount
                amount={priceSar}
                fractionDigits={0}
                freeLabel
              />
            </span>
            {/*
              المجاني يعرض سعره القديم كالمدفوع تماماً: تنزيل السعر إلى صفر
              أقوى خصم في المتجر، وإخفاء «قبل» يجعله يبدو منتجاً بلا قيمة.
            */}
            {pricing.kind !== "unknown" && pricing.compareAt !== null ? (
              <span className="etra-course-card__price-before">
                <SaudiRiyalAmount
                  amount={pricing.compareAt}
                  fractionDigits={0}
                  struck
                />
                <span className="etra-course-card__saving">
                  وفّرت{" "}
                  <SaudiRiyalAmount
                    amount={pricing.savings ?? 0}
                    fractionDigits={0}
                  />
                </span>
              </span>
            ) : null}
          </span>
          <div className="etra-course-card__foot-actions">
            {onDetailsClick ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={onDetailsClick}
              >
                {cta}
              </Button>
            ) : ctaTo ? (
              <Button variant="secondary" size="sm" to={ctaTo}>
                {cta}
              </Button>
            ) : null}
            {onAddToCart ? (
              <Button
                type="button"
                variant="primary"
                size="sm"
                onClick={onAddToCart}
              >
                {primaryActionLabel}
              </Button>
            ) : null}
          </div>
          </div>
        </div>
      </div>
    </article>
  );
}
