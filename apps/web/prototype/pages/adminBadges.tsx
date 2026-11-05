import { useState } from 'react'
import {
  BADGE_CONDITION_TYPES,
  BADGE_EVENT_TYPES,
  BADGE_OPERATORS,
  BADGE_RARITIES,
  TEXT_CONDITION_TYPES,
} from '@etra/validators'
import { Badge } from '../components/Badge/Badge'
import { Button } from '../components/Button/Button'
import { Card } from '../components/Card/Card'
import { Container } from '../components/Container/Container'
import { ImageUploader } from '../components/ImageUploader/ImageUploader'
import {
  InputField,
  SelectField,
  TextAreaField,
} from '../components/InputField/InputField'
import { PageHeader } from '../components/PageHeader/PageHeader'
import { DashboardResourceState } from '../components/ResourceState/ResourceState'
import { Table } from '../components/Table/Table'
import {
  backendDelete,
  backendErrorMessage,
  backendPatch,
  backendPost,
} from '../lib/backendClient'
import { formatArNumber } from '../lib/formatAr'
import { useBackendResource } from '../lib/useBackendResource'
import { rarityLabel, rarityTone, type BadgeRarity } from '../lib/badgesData'
import {
  CONDITION_LABEL,
  EVENT_LABEL,
  OPERATOR_LABEL,
  conditionHint,
  rulePayload,
  validateBadgeForm,
  validateRuleForm,
  type AdminBadge,
  type AdminBadgeRule,
  type BadgeForm,
  type RuleForm,
  badgePayload,
  slugify,
} from '../lib/adminBadgesForm'
import { confirmDialog } from '../components/ConfirmDialog/ConfirmDialog'

/**
 * إدارة الأوسمة وقواعدها.
 *
 * ### لماذا شاشة واحدة بجدولين
 *
 * القاعدة بلا وسامها بلا معنى، والوسام بلا قاعدة لا يُمنح أبداً. فصلهما في
 * شاشتين كان سيجعل إنشاء وسام عاملٍ رحلةً بين صفحتين ينسى الأدمن نصفها —
 * وهو بالضبط ما ينتج أوسمة معطّلة صامتة.
 *
 * ### منطق النماذج في `lib/adminBadgesForm.ts`
 *
 * لأن `vitest` هنا يطابق `.ts` دون `.tsx`، فما يُكتب في هذا الملف غير قابل
 * للاختبار. التحقّق وبناء الحمولة مستخرجان هناك ومغطّيان باختبارات.
 */

const NO_BADGES: AdminBadge[] = []
const NO_RULES: AdminBadgeRule[] = []

const EMPTY_BADGE: BadgeForm = {
  name: '',
  slug: '',
  description: '',
  icon: '',
  category: '',
  rarity: 'COMMON',
  active: true,
}

const EMPTY_RULE: RuleForm = {
  eventType: 'COURSE_COMPLETED',
  conditionType: 'COMPLETED_COURSES_COUNT',
  operator: 'GTE',
  conditionValue: '1',
  active: true,
}

export function AdminBadges() {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const [editingId, setEditingId] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<BadgeForm>(EMPTY_BADGE)
  /*
   * قصٌّ لم يُعتمد بعد يقفل «حفظ».
   *
   * وإلا يضبط الأدمن الأيقونة في المعاينة ثم يحفظ قبل «اعتماد ورفع» —
   * فيُحفظ الرابط القديم بلا تنبيه، وما اختاره يضيع.
   */
  const [iconBusy, setIconBusy] = useState(false)

  /** الوسام المفتوحة قواعده. `null` يعني لا جدول قواعد معروضاً. */
  const [rulesFor, setRulesFor] = useState<AdminBadge | null>(null)
  const [ruleForm, setRuleForm] = useState<RuleForm>(EMPTY_RULE)
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)

  const badgesResource = useBackendResource<AdminBadge[]>({
    path: '/badges/admin',
    initial: NO_BADGES,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل الأوسمة.',
  })

  // `path: null` يوقف الجلب حتى يُختار وسام — لا نداء بمعرّف غير موجود.
  const rulesResource = useBackendResource<AdminBadgeRule[]>({
    path: rulesFor ? `/badges/admin/${rulesFor.id}/rules` : null,
    initial: NO_RULES,
    isEmpty: (items) => items.length === 0,
    errorMessage: 'تعذّر تحميل قواعد الوسام.',
  })

  function set(patch: Partial<BadgeForm>) {
    setForm((current) => ({ ...current, ...patch }))
  }
  function setRule(patch: Partial<RuleForm>) {
    setRuleForm((current) => ({ ...current, ...patch }))
  }

  function openCreate() {
    setEditingId(null)
    setForm(EMPTY_BADGE)
    setShowForm(true)
    setError(null)
  }

  function openEdit(row: AdminBadge) {
    setEditingId(row.id)
    setForm({
      name: row.name,
      slug: row.slug,
      description: row.description ?? '',
      icon: row.icon ?? '',
      category: row.category ?? '',
      rarity: row.rarity,
      active: row.active,
    })
    setShowForm(true)
    setError(null)
  }

  async function saveBadge() {
    const problem = validateBadgeForm(form)
    if (problem) {
      setError(problem)
      return
    }
    setBusyId(editingId ?? 'new')
    setError(null)
    try {
      const body = badgePayload(form)
      if (editingId) await backendPatch(`/badges/admin/${editingId}`, body)
      else await backendPost('/badges/admin', body)
      setShowForm(false)
      setEditingId(null)
      setForm(EMPTY_BADGE)
      badgesResource.retry()
      setNotice('حُفظ الوسام.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ الوسام.'))
    } finally {
      setBusyId(null)
    }
  }

  async function removeBadge(row: AdminBadge) {
    if (
      !(await confirmDialog(
        `حذف الوسام «${row.name}»؟ من ناله يحتفظ به، لكنه لن يُمنح لأحد بعد الآن.`,
      ))
    ) {
      return
    }
    setBusyId(row.id)
    setError(null)
    try {
      await backendDelete(`/badges/admin/${row.id}`)
      if (rulesFor?.id === row.id) setRulesFor(null)
      badgesResource.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حذف الوسام.'))
    } finally {
      setBusyId(null)
    }
  }

  async function saveRule() {
    if (!rulesFor) return
    const problem = validateRuleForm(ruleForm)
    if (problem) {
      setError(problem)
      return
    }
    setBusyId('rule')
    setError(null)
    try {
      const body = rulePayload(ruleForm)
      if (editingRuleId) {
        await backendPatch(`/badges/admin/rules/${editingRuleId}`, body)
      } else {
        await backendPost('/badges/admin/rules', {
          ...body,
          badgeId: rulesFor.id,
        })
      }
      setRuleForm(EMPTY_RULE)
      setEditingRuleId(null)
      rulesResource.retry()
      badgesResource.retry()
      setNotice('حُفظت القاعدة.')
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حفظ القاعدة.'))
    } finally {
      setBusyId(null)
    }
  }

  async function removeRule(rule: AdminBadgeRule) {
    if (!(await confirmDialog('حذف هذه القاعدة؟'))) return
    setBusyId(rule.id)
    try {
      await backendDelete(`/badges/admin/rules/${rule.id}`)
      rulesResource.retry()
      badgesResource.retry()
    } catch (err) {
      setError(backendErrorMessage(err, 'تعذّر حذف القاعدة.'))
    } finally {
      setBusyId(null)
    }
  }

  const isTextCondition = (TEXT_CONDITION_TYPES as readonly string[]).includes(
    ruleForm.conditionType,
  )

  return (
    <Container>
      <PageHeader
        title="الأوسمة"
        subtitle="عرّف الوسام وشروط استحقاقه. الشروط تُقرأ من هنا، فإضافة وسام لا تحتاج نشر كود."
        actions={
          <Button
            variant="primary"
            onClick={showForm ? () => setShowForm(false) : openCreate}
          >
            {showForm ? 'إلغاء' : 'إضافة وسام +'}
          </Button>
        }
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, marginBottom: 12 }}
        >
          {error}
        </p>
      ) : null}
      {notice && !error ? (
        <p className="etra-small" role="status" style={{ marginBottom: 12 }}>
          {notice}
        </p>
      ) : null}

      {showForm ? (
        <Card style={{ marginBottom: 16, display: 'grid', gap: 12 }}>
          <div
            style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}
          >
            <InputField
              id="badge-name"
              label="اسم الوسام"
              value={form.name}
              placeholder="مستكشف المعسكرات"
              onChange={(e) => {
                const name = e.target.value
                // الـslug يتبع الاسم عند الإنشاء فقط: تغييره لوسام قائم
                // يكسر أي رابط محفوظ لصفحته.
                set(editingId ? { name } : { name, slug: slugify(name) })
              }}
            />
            <InputField
              id="badge-slug"
              label="المعرّف (إنجليزي)"
              value={form.slug}
              placeholder="course-explorer"
              onChange={(e) => set({ slug: e.target.value })}
            />
            <InputField
              id="badge-category"
              label="التصنيف (اختياري)"
              value={form.category}
              placeholder="التعلّم"
              onChange={(e) => set({ category: e.target.value })}
            />
            <SelectField
              id="badge-rarity"
              label="الندرة"
              value={form.rarity}
              onChange={(e) =>
                set({ rarity: e.target.value as BadgeRarity })
              }
            >
              {BADGE_RARITIES.map((r) => (
                <option key={r} value={r}>
                  {rarityLabel(r)}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="badge-active"
              label="الحالة"
              value={form.active ? 'yes' : 'no'}
              onChange={(e) => set({ active: e.target.value === 'yes' })}
            >
              <option value="yes">فعّال</option>
              <option value="no">معطّل</option>
            </SelectField>
          </div>
          <TextAreaField
            id="badge-desc"
            label="الوصف (يظهر للمستخدم)"
            value={form.description}
            onChange={(e) => set({ description: e.target.value })}
          />
          {/*
            رفعٌ من الجهاز بدل «الصق رابطاً».
            كان الحقل يطلب رابطاً على `files.etra.sa` — وهو تخزيننا نحن، فلا
            سبيل للأدمن أن يضع فيه شيئاً أصلاً إلا برفعٍ يدوي خارج المنصة.
            فينتهي به الأمر إلى رابط موقع آخر يتغيّر أو يسقط، أو إلى أوسمة
            بلا أيقونة.
          */}
          <ImageUploader
            label="أيقونة الوسام (اختيارية)"
            spec="badgeIcon"
            value={form.icon || null}
            onChange={(url) => set({ icon: url ?? '' })}
            onBusyChange={setIconBusy}
          />
          <div>
            <Button
              variant="primary"
              onClick={saveBadge}
              disabled={busyId !== null || iconBusy}
            >
              {busyId !== null
                ? 'جارٍ الحفظ...'
                : iconBusy
                  ? 'اعتمد الأيقونة أولاً'
                  : editingId
                    ? 'حفظ التعديل'
                    : 'إنشاء الوسام'}
            </Button>
          </div>
        </Card>
      ) : null}

      <DashboardResourceState
        state={badgesResource}
        emptyTitle="لا توجد أوسمة بعد"
        emptyDescription="أنشئ أول وسام ثم أضف له شرط استحقاق."
        emptyAction={<Button onClick={openCreate}>إضافة وسام</Button>}
        onRetry={badgesResource.retry}
      >
        {(rows) => (
          <Table
            rowKey={(r) => r.id}
            rows={rows}
            columns={[
              { key: 'name', header: 'الوسام', render: (r) => r.name },
              {
                key: 'rarity',
                header: 'الندرة',
                render: (r) => (
                  <Badge tone={rarityTone(r.rarity)}>
                    {rarityLabel(r.rarity)}
                  </Badge>
                ),
              },
              {
                key: 'rules',
                header: 'الشروط',
                render: (r) => (
                  // وسام بلا شرط لا يُمنح أبداً — يُعرض بلون تحذيري لا رمادي.
                  <Badge tone={r._count?.rules ? 'success' : 'warning'}>
                    {formatArNumber(r._count?.rules ?? 0)}
                  </Badge>
                ),
              },
              {
                key: 'awards',
                header: 'المُنِحوه',
                render: (r) => formatArNumber(r._count?.awards ?? 0),
              },
              {
                key: 'active',
                header: 'الحالة',
                render: (r) => (
                  <Badge tone={r.active ? 'success' : 'gray'}>
                    {r.active ? 'فعّال' : 'معطّل'}
                  </Badge>
                ),
              },
              {
                key: 'actions',
                header: '',
                render: (r) => (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setRulesFor(r)
                        setEditingRuleId(null)
                        setRuleForm(EMPTY_RULE)
                      }}
                    >
                      الشروط
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyId === r.id}
                      onClick={() => openEdit(r)}
                    >
                      تعديل
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={busyId === r.id}
                      onClick={() => removeBadge(r)}
                    >
                      حذف
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>

      {rulesFor ? (
        <Card style={{ marginTop: 24, display: 'grid', gap: 12 }}>
          <PageHeader
            title={`شروط: ${rulesFor.name}`}
            subtitle="يُمنح الوسام إذا تحقّقت كل شروط نوع الحدث الواحد معاً."
            actions={
              <Button variant="ghost" onClick={() => setRulesFor(null)}>
                إغلاق
              </Button>
            }
          />

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 12,
            }}
          >
            <SelectField
              id="rule-event"
              label="الحدث"
              value={ruleForm.eventType}
              onChange={(e) => setRule({ eventType: e.target.value })}
            >
              {BADGE_EVENT_TYPES.map((t) => (
                <option key={t} value={t}>
                  {EVENT_LABEL[t] ?? t}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="rule-condition"
              label="المقياس"
              value={ruleForm.conditionType}
              onChange={(e) => setRule({ conditionType: e.target.value })}
            >
              {BADGE_CONDITION_TYPES.map((t) => (
                <option key={t} value={t}>
                  {CONDITION_LABEL[t] ?? t}
                </option>
              ))}
            </SelectField>
            <SelectField
              id="rule-operator"
              label="المقارنة"
              value={ruleForm.operator}
              onChange={(e) => setRule({ operator: e.target.value })}
            >
              {BADGE_OPERATORS.map((o) => (
                <option key={o} value={o}>
                  {OPERATOR_LABEL[o] ?? o}
                </option>
              ))}
            </SelectField>
            <InputField
              id="rule-value"
              label="القيمة"
              value={ruleForm.conditionValue}
              hint={conditionHint(ruleForm.conditionType)}
              dir={isTextCondition ? 'ltr' : undefined}
              onChange={(e) => setRule({ conditionValue: e.target.value })}
            />
          </div>

          <div>
            <Button
              variant="primary"
              onClick={saveRule}
              disabled={busyId !== null}
            >
              {editingRuleId ? 'حفظ الشرط' : 'إضافة شرط'}
            </Button>
            {editingRuleId ? (
              <Button
                variant="ghost"
                onClick={() => {
                  setEditingRuleId(null)
                  setRuleForm(EMPTY_RULE)
                }}
              >
                إلغاء التعديل
              </Button>
            ) : null}
          </div>

          <DashboardResourceState
            state={rulesResource}
            emptyTitle="لا شروط لهذا الوسام"
            emptyDescription="وسام بلا شرط لا يُمنح لأحد — أضف شرطاً واحداً على الأقل."
            onRetry={rulesResource.retry}
          >
            {(rules) => (
              <Table
                rowKey={(r) => r.id}
                rows={rules}
                columns={[
                  {
                    key: 'event',
                    header: 'الحدث',
                    render: (r) => EVENT_LABEL[r.eventType] ?? r.eventType,
                  },
                  {
                    key: 'condition',
                    header: 'الشرط',
                    render: (r) =>
                      `${CONDITION_LABEL[r.conditionType] ?? r.conditionType} ${
                        OPERATOR_LABEL[r.operator] ?? r.operator
                      } ${r.conditionValue}`,
                  },
                  {
                    key: 'active',
                    header: 'الحالة',
                    render: (r) => (
                      <Badge tone={r.active ? 'success' : 'gray'}>
                        {r.active ? 'فعّال' : 'معطّل'}
                      </Badge>
                    ),
                  },
                  {
                    key: 'actions',
                    header: '',
                    render: (r) => (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            setEditingRuleId(r.id)
                            setRuleForm({
                              eventType: r.eventType,
                              conditionType: r.conditionType,
                              operator: r.operator,
                              conditionValue: r.conditionValue,
                              active: r.active,
                            })
                          }}
                        >
                          تعديل
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          disabled={busyId === r.id}
                          onClick={() => removeRule(r)}
                        >
                          حذف
                        </Button>
                      </div>
                    ),
                  },
                ]}
              />
            )}
          </DashboardResourceState>
        </Card>
      ) : null}
    </Container>
  )
}
