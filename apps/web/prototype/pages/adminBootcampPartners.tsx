import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { SelectField } from '../components/InputField/InputField'
import { PartnerLogo } from '../components/PartnerLockup/PartnerLockup'
import type { BootcampPartnerLink } from '../lib/bootcampForm'
import {
  MAX_BOOTCAMP_PARTNERS,
  PARTNERSHIP_LABELS,
  PARTNERSHIP_TYPE_NAMES,
  PARTNERSHIP_TYPES,
  partnershipLine,
  type AdminPartner,
  type PartnershipType,
} from '../lib/partners'
import { formatArNumber } from '../lib/formatAr'

type Props = {
  links: BootcampPartnerLink[]
  partners: AdminPartner[]
  accreditationConfirmed: boolean
  disabled?: boolean
  onChange: (patch: {
    partners?: BootcampPartnerLink[]
    accreditationConfirmed?: boolean
  }) => void
}

/**
 * شركاء المعسكر في نموذج الأدمن: جهة + نوع العلاقة، حتى ثلاثة، بترتيب العرض.
 *
 * المعاينة تحت الصفوف هي الصياغة نفسها التي تظهر للزائر وفي الشهادة — يرى
 * الأدمن «برعاية بنك …» قبل الحفظ لا بعد أن يشاركه الناس.
 */
export function BootcampPartnersField({
  links,
  partners,
  accreditationConfirmed,
  disabled = false,
  onChange,
}: Props) {
  const byId = new Map(partners.map((partner) => [partner.id, partner]))
  const linked = new Set(links.map((link) => link.partnerId))
  // المؤرشف لا يُختار من جديد، ويبقى في صفّه إن كان مرتبطاً قبل أرشفته.
  const selectable = partners.filter((partner) => partner.archivedAt === null)
  const canAdd =
    links.length < MAX_BOOTCAMP_PARTNERS &&
    selectable.some((partner) => !linked.has(partner.id))

  const update = (index: number, patch: Partial<BootcampPartnerLink>) =>
    onChange({
      partners: links.map((link, i) => (i === index ? { ...link, ...patch } : link)),
    })
  const move = (index: number, by: -1 | 1) => {
    const next = [...links]
    const [item] = next.splice(index, 1)
    next.splice(index + by, 0, item!)
    onChange({ partners: next })
  }

  const preview = links
    .map((link) => {
      const partner = byId.get(link.partnerId)
      return partner ? { name: partner.name, type: link.type } : null
    })
    .filter((item): item is { name: string; type: PartnershipType } => item !== null)
  const hasAccreditation = links.some((link) => link.type === 'ACCREDITATION')

  return (
    <fieldset className="bootcamp-partners-field" disabled={disabled}>
      <legend>
        شركاء المعسكر <span className="etra-small">(اختياري — حتى {formatArNumber(MAX_BOOTCAMP_PARTNERS)})</span>
      </legend>
      <p className="etra-small" style={{ margin: 0 }}>
        يظهر «إترا × الشريك» في البطاقة وصفحة المعسكر وداخل حساب الطالب وعلى الشهادة. الترتيب هنا ترتيب العرض.{' '}
        <a href="/admin/partners" target="_blank" rel="noopener">
          إدارة الشركاء ↗
        </a>
      </p>

      {links.length ? (
        <ol className="bootcamp-partners-field__rows">
          {links.map((link, index) => {
            const current = byId.get(link.partnerId)
            return (
              <li key={`${link.partnerId}-${index}`} className="bootcamp-partners-field__row">
                {current ? <PartnerLogo partner={current} size="md" /> : <span className="bootcamp-partners-field__slot" aria-hidden="true" />}
                <SelectField
                  id={`bc-partner-${index}`}
                  label="الجهة"
                  value={link.partnerId}
                  onChange={(e) => update(index, { partnerId: e.target.value })}
                >
                  <option value="">اختر جهة…</option>
                  {partners
                    .filter(
                      (partner) =>
                        partner.id === link.partnerId ||
                        (partner.archivedAt === null && !linked.has(partner.id)),
                    )
                    .map((partner) => (
                      <option key={partner.id} value={partner.id}>
                        {partner.name}
                        {partner.archivedAt ? ' (مؤرشفة)' : ''}
                      </option>
                    ))}
                </SelectField>
                <SelectField
                  id={`bc-partner-type-${index}`}
                  label="نوع العلاقة"
                  value={link.type}
                  onChange={(e) => update(index, { type: e.target.value as PartnershipType })}
                >
                  {PARTNERSHIP_TYPES.map((type) => (
                    <option key={type} value={type}>
                      {PARTNERSHIP_TYPE_NAMES[type]} — «{PARTNERSHIP_LABELS[type]}»
                    </option>
                  ))}
                </SelectField>
                <div className="bootcamp-partners-field__tools">
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="تقديم الشريك"
                    disabled={index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp size={16} aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="تأخير الشريك"
                    disabled={index === links.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown size={16} aria-hidden />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label="إزالة الشريك"
                    onClick={() => onChange({ partners: links.filter((_, i) => i !== index) })}
                  >
                    <Trash2 size={16} aria-hidden />
                  </Button>
                </div>
              </li>
            )
          })}
        </ol>
      ) : null}

      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
        <Button
          size="sm"
          variant="secondary"
          disabled={!canAdd}
          onClick={() =>
            onChange({ partners: [...links, { partnerId: '', type: 'PARTNERSHIP' }] })
          }
        >
          إضافة شريك +
        </Button>
        {!selectable.length ? (
          <span className="etra-small">لا جهات بعد — أضفها من «إدارة الشركاء» ثم عد هنا.</span>
        ) : null}
      </div>

      {preview.length ? (
        <p className="bootcamp-partners-field__preview" aria-live="polite">
          يظهر للزائر: <strong>{partnershipLine(preview)}</strong>
        </p>
      ) : null}

      {hasAccreditation ? (
        <label className="bootcamp-partners-field__confirm">
          <input
            type="checkbox"
            checked={accreditationConfirmed}
            onChange={(e) => onChange({ accreditationConfirmed: e.target.checked })}
          />
          <span>
            أؤكّد أن هذا المعسكر معتمد فعلاً من الجهة باتفاق مكتوب. «معتمد من» تُطبع على شهادات الطلاب، وادّعاؤها
            بلا اتفاق مسؤولية على المنصّة.
          </span>
        </label>
      ) : null}
    </fieldset>
  )
}
