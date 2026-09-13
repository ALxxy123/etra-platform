import { useEffect, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '../components/Button/Button'
import { InputField, SelectField } from '../components/InputField/InputField'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
import { PartnerLockup } from '../components/PartnerLockup/PartnerLockup'
import type { BootcampPartnerLink } from '../lib/bootcampForm'
import { MAX_BOOTCAMP_PARTNERS, PARTNERSHIP_TYPES, PARTNERSHIP_TYPE_NAMES, type PartnershipType } from '../lib/partners'

type Props = {
  links: BootcampPartnerLink[]
  accreditationConfirmed: boolean
  disabled?: boolean
  onBusyChange: (busy: boolean) => void
  onChange: (patch: { partners?: BootcampPartnerLink[]; accreditationConfirmed?: boolean }) => void
}

export function BootcampPartnersField({ links, accreditationConfirmed, disabled = false, onBusyChange, onChange }: Props) {
  const [uploads, setUploads] = useState<Record<string, boolean>>({})
  const keyFor = (link: BootcampPartnerLink) => link.clientId ?? link.partnerId
  const busy = links.some(link => uploads[keyFor(link)])
  useEffect(() => { onBusyChange(busy) }, [busy, onBusyChange])
  useEffect(() => () => onBusyChange(false), [onBusyChange])
  const update = (index: number, patch: Partial<BootcampPartnerLink>) =>
    onChange({ partners: links.map((link, i) => i === index ? { ...link, ...patch } : link) })
  const preview = links.filter(link => link.name?.trim()).map((link, i) => ({
    id: keyFor(link) || String(i), name: link.name!.trim(), logoUrl: link.logoUrl ?? null,
    type: link.type, slug: '', hasPage: false, websiteUrl: null, bio: null,
  }))
  return (
    <fieldset className="bootcamp-partners-field" disabled={disabled}>
      <legend>شراكة المعسكر <span className="etra-small">(اختياري)</span></legend>
      <p className="etra-small" style={{ margin: 0 }}>إذا كان المعسكر بالشراكة مع جهة، أضف اسمها وشعارها هنا ليظهرا مع المعسكر.</p>
      <ol className="bootcamp-partners-field__rows">
        {links.map((link, index) => (
          <li key={keyFor(link)} className="bootcamp-partners-field__entry">
            <div className="bootcamp-partners-field__details">
              <InputField id={`bc-partner-name-${index}`} label="اسم الجهة" maxLength={120} value={link.name ?? ''} onChange={e => update(index, { name: e.target.value })} />
              <SelectField id={`bc-partner-type-${index}`} label="نوع العلاقة" value={link.type} onChange={e => update(index, { type: e.target.value as PartnershipType })}>
                {PARTNERSHIP_TYPES.map(type => <option key={type} value={type}>{PARTNERSHIP_TYPE_NAMES[type]}</option>)}
              </SelectField>
              <Button size="sm" variant="ghost" aria-label={`إزالة ${link.name || 'الجهة'}`} onClick={() => onChange({ partners: links.filter((_, i) => i !== index) })}><Trash2 size={16} aria-hidden /></Button>
            </div>
            <ImageUploader spec="partnerLogo" label="شعار الجهة" value={link.logoUrl ?? null} disabled={disabled} onChange={logoUrl => update(index, { logoUrl })} onBusyChange={value => setUploads(current => current[keyFor(link)] === value ? current : { ...current, [keyFor(link)]: value })} />
          </li>
        ))}
      </ol>
      <Button size="sm" variant="secondary" disabled={links.length >= MAX_BOOTCAMP_PARTNERS} onClick={() => onChange({ partners: [...links, { partnerId: '', clientId: crypto.randomUUID(), name: '', logoUrl: null, type: 'PARTNERSHIP' }] })}>إضافة جهة شريكة +</Button>
      {preview.length ? <div className="bootcamp-partners-field__preview" aria-live="polite"><p className="etra-small">معاينة ظهور الشراكة</p><PartnerLockup partners={preview} variant="hero" /></div> : null}
      {busy ? <p role="status" className="etra-small">اعتمد رفع شعار الجهة قبل حفظ المعسكر.</p> : null}
      {links.some(link => link.type === 'ACCREDITATION') ? <label className="bootcamp-partners-field__confirm"><input type="checkbox" checked={accreditationConfirmed} onChange={e => onChange({ accreditationConfirmed: e.target.checked })} /><span>أؤكّد أن هذا المعسكر معتمد من الجهة باتفاق مكتوب.</span></label> : null}
    </fieldset>
  )
}
