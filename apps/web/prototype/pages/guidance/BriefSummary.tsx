import { CONFIDENCE_LABEL, durationLabel, type BriefView } from '../../lib/guidanceAssessment'

/**
 * خلاصة التقرير المجاني للطالب كما يقرؤها الفريق (المضيف، الأدمن، المرشد):
 * المستوى المقترح وثقة القياس والمدة والفجوات وما لم يُقس.
 */
export function BriefSummary({ brief }: { brief: BriefView | null | undefined }) {
  if (!brief) return <p className="guidance-admin__muted">لم يُكمل الطالب تقييماً بعد.</p>
  const ar = (n: number) => n.toLocaleString('ar-SA')
  return (
    <div className="guidance-editor__nested">
      <strong>تقريره المجاني: {brief.track.title}</strong>
      <span>
        المستوى المقترح: {brief.recommendedLevel?.title ?? '—'} · ثقة القياس: {CONFIDENCE_LABEL[brief.overallConfidence]} · المدة:{' '}
        {durationLabel(brief)}
      </span>
      {brief.strengths.length > 0 ? <span>نقاط القوة: {brief.strengths.join('، ')}</span> : null}
      {brief.gaps.length > 0 ? (
        <span>الفجوات: {brief.gaps.map((g) => `${g.name} (${ar(g.estimatedLevel)}←${ar(g.targetLevel)})`).join('، ')}</span>
      ) : null}
      {brief.unmeasured.length > 0 ? <span>غير مقاس: {brief.unmeasured.join('، ')}</span> : null}
    </div>
  )
}
