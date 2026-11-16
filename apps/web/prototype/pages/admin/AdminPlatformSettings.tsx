import { useMemo, useState } from "react";
import type { GuidanceBusinessCalendar } from "@etra/validators";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { InputField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { Switch } from "../../components/Switch/Switch";
import { backendErrorMessage, backendPatch } from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { invalidatePublicSettings } from "../../lib/publicSettings";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty } from "./shared";

type SettingValue = string | number | boolean | GuidanceBusinessCalendar | null;

type AdminSetting = {
  key: string;
  label: string;
  group: string;
  isPublic: boolean;
  value: SettingValue;
  defaultValue: SettingValue;
};

const EMPTY_SETTINGS: AdminSetting[] = [];

// كانت المجموعات غير المسمّاة تظهر بمفاتيحها الإنجليزية الخام فوق البطاقة
// (`auth`، `video`، `student`) — أُكملت هنا مع إضافة `registration`.
const SETTING_GROUP_LABELS: Record<string, string> = {
  registration: "التسجيل والطلبات",
  store: "المتجر",
  auth: "الدخول والأمان",
  finance: "التوزيع المالي",
  student: "الطلاب",
  video: "المقاطع المرفوعة",
  invoice: "الفوترة",
  ambassadors: "برنامج السفراء",
  guidance: "إرشاد إترا",
};

// ترتيب العرض: بوّابات التسجيل أولاً — هي ما يُفتح ويُغلق بتواتر، وبقيّة
// المفاتيح أرقامٌ تُضبط مرة وتُنسى. وما لا يُذكر هنا يأتي بعدها بترتيب الخادم.
const GROUP_ORDER = ["registration", "store", "auth"];

/**
 * تنبيهٌ تحت مفاتيح بعينها. مساراً `/collaborate` وجهتهما نموذجا Jotform
 * خارجيان لا يمرّان بخادمنا، فإغلاقهما يخفي النداء من الموقع ولا يمنع من
 * يملك الرابط المباشر من الإرسال. قول ذلك هنا أوضح من ترك الأدمن يكتشفه.
 */
const SETTING_HINTS: Record<string, string> = {
  "registration.bootcampProposalOpen":
    "يخفي النداء من الموقع فقط — أوقف النموذج في Jotform أيضاً لمنع الإرسال.",
  "registration.clubPartnershipOpen":
    "يخفي النداء من الموقع فقط — أوقف النموذج في Jotform أيضاً لمنع الإرسال.",
  "registration.mentorOpen":
    "يُغلق النموذج ويرفض الخادم أي طلب — إغلاق تامّ.",
  "registration.ambassadorOpen":
    "يُغلق نموذج السفراء ويرفض الخادم أي طلب جديد — إغلاق تامّ. السفراء الحاليون لا يتأثرون.",
  "payments.checkout.linkDeactivationMode":
    "off يوقف مهمة الروابط فقط. dry-run يقرأ البوابة وقد يحرّر حجوزات الكوبونات محلياً؛ live يوقف الروابط لدى StreamPay أيضاً. النشر الأول: off مع تعطيل إرسال صلاحية الرابط. لا تفعّل dry-run أو live قبل التحقق من توافق البوابة واعتماده.",
};

export function AdminPlatformSettings() {
  const [draft, setDraft] = useState<Record<string, SettingValue>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const settingsResource = useBackendResource({
    path: "/settings/admin",
    initial: EMPTY_SETTINGS,
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل إعدادات المنصة",
  });
  const settings = settingsResource.data;

  // المسودّة تحمل المعدَّل فقط، فالقيم القادمة من الخادم تبقى مرجعاً
  // وزر «حفظ» يرسل ما تغيّر لا الكتالوج كله.
  const groups = useMemo(() => {
    const byGroup = new Map<string, AdminSetting[]>();
    for (const setting of settings) {
      // سياسة خصم السفراء تُحرَّر من صفحة البرنامج نفسها (بسجل تدقيق).
      if (setting.group === "plans" || setting.group === "ambassadorPerks") continue;
      const list = byGroup.get(setting.group) ?? [];
      list.push(setting);
      byGroup.set(setting.group, list);
    }
    return [...byGroup.entries()].sort(([a], [b]) => {
      const rank = (g: string) => {
        const index = GROUP_ORDER.indexOf(g);
        return index === -1 ? GROUP_ORDER.length : index;
      };
      return rank(a) - rank(b);
    });
  }, [settings]);

  // المقارنة بالقيمة نفسها لا بنصّها: `String(false)` و`String(0)` يخفيان
  // تغييرات حقيقية، فمفتاحٌ أُطفئ ثم أُعيد لا يُحسب معدَّلاً وهذا هو المراد،
  // لكن `false` مقابل `""` كان سيُحسب متطابقاً لو قارنّا النصوص.
  const dirtyKeys = Object.keys(draft).filter((key) => {
    const setting = settings.find((s) => s.key === key);
    return setting !== undefined && draft[key] !== setting.value;
  });

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const patch: Record<string, SettingValue> = {};
      for (const key of dirtyKeys) {
        const setting = settings.find((s) => s.key === key);
        if (!setting) continue;
        const raw = draft[key];
        if (key === 'guidance.reviews.responseHours') {
          patch[key] = raw === '' || raw === null ? null : Number(raw);
          continue;
        }
        // القيمة المنطقية تُمرَّر كما هي: تحويلها إلى نصّ يجعلها `"true"`
        // ويرفضها `z.boolean()` في الخادم.
        patch[key] =
          typeof setting.value === "number" ? Number(raw) : (raw ?? "");
      }
      await backendPatch("/settings/admin", patch);
      setDraft({});
      setSaved(true);
      settingsResource.retry();
      // بوّابات التسجيل مقروءة في الواجهة العامة بكاش على مستوى الوحدة —
      // إبطاله هنا يجعل أثر التبديل يظهر بلا إعادة تحميل الصفحة.
      invalidatePublicSettings();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ الإعدادات."));
    } finally {
      setBusy(false);
    }
  }

  if (settingsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="إعدادات المنصة" />
        <DashboardResourceState
          state={settingsResource}
          emptyTitle="لا توجد إعدادات"
          onRetry={settingsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader
        title="إعدادات المنصة"
        actions={
          <Button
            variant="primary"
            onClick={save}
            disabled={busy || dirtyKeys.length === 0}
          >
            {busy
              ? "جارٍ الحفظ..."
              : `حفظ${dirtyKeys.length ? ` (${formatArNumber(dirtyKeys.length)})` : ""}`}
          </Button>
        }
      />

      {error ? <AdminEmpty text={error} /> : null}
      {saved && !dirtyKeys.length ? (
        <AdminEmpty text="حُفظت الإعدادات وسرت على المتجر فوراً." />
      ) : null}

      <nav className="admin-settings-nav" aria-label="أقسام الإعدادات">
        {groups.map(([group]) => <a key={group} href={`#settings-${group}`}>{SETTING_GROUP_LABELS[group] ?? group}</a>)}
      </nav>
      {groups.map(([group, items]) => {
        // مجموعة فيها مفاتيح تبديل تُعرض عموداً واحداً: صفّ المفتاح يمتدّ
        // بعرض البطاقة، فلو بقي العمودان لسقط كل حقل رسالة في نصفٍ وحده
        // وترك النصف الآخر فارغاً. والرسائل جملٌ عربية يناسبها العرض الكامل.
        const hasSwitch = items.some((s) => typeof s.value === "boolean");
        return (
        <Card key={group} id={`settings-${group}`} className="admin-settings-section" style={{ marginBottom: 16 }}>
          <h2 className="etra-h4">{SETTING_GROUP_LABELS[group] ?? group}</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: hasSwitch ? "1fr" : "1fr 1fr",
              gap: 12,
              marginTop: 12,
            }}
          >
            {items.map((setting) => {
              const hint =
                SETTING_HINTS[setting.key] ??
                (setting.isPublic ? "يظهر للزوار" : "داخلي");

              if (setting.key === "guidance.sla.calendar" && typeof setting.value === "object") {
                const calendar = (draft[setting.key] ?? setting.value) as GuidanceBusinessCalendar;
                const updateCalendar = (patch: Partial<GuidanceBusinessCalendar>) =>
                  setDraft({ ...draft, [setting.key]: { ...calendar, ...patch } });
                return (
                  <fieldset key={setting.key} style={{ gridColumn: "1 / -1", border: 0, padding: 0 }}>
                    <legend>{setting.label}</legend>
                    <p className="etra-field__hint">يطبق على الأسئلة الجديدة؛ الأسئلة القائمة تحتفظ بتقويمها وإجازاتها. يتفق الفريق مع المرشد على هذه المواعيد.</p>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginBlock: 12 }}>
                      {["الأحد", "الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"].map((day, index) => (
                        <label key={day}>
                          <input type="checkbox" checked={calendar.days.includes(index)} onChange={(event) => updateCalendar({ days: event.target.checked ? [...calendar.days, index].sort() : calendar.days.filter((d) => d !== index) })} /> {day}
                        </label>
                      ))}
                    </div>
                    <InputField id="guidance-workday-start" label="بداية الدوام بتوقيت الرياض (ساعة من ٠ إلى ٢٣)" type="number" min={0} max={23} value={String(calendar.startHour)} onChange={(event) => updateCalendar({ startHour: Number(event.target.value) })} />
                    <InputField id="guidance-workday-end" label="نهاية الدوام بتوقيت الرياض (ساعة من ١ إلى ٢٤)" type="number" min={1} max={24} value={String(calendar.endHour)} onChange={(event) => updateCalendar({ endHour: Number(event.target.value) })} />
                  </fieldset>
                );
              }

              if (typeof setting.value === "boolean") {
                const checked = (draft[setting.key] ??
                  setting.value) as boolean;
                return (
                  <div
                    key={setting.key}
                    className="etra-field"
                    style={{ gridColumn: "1 / -1" }}
                  >
                    <Switch
                      id={`setting-${setting.key}`}
                      label={setting.label}
                      checked={checked}
                      onCheckedChange={(next) =>
                        setDraft({ ...draft, [setting.key]: next })
                      }
                      stateText={checked ? "مفتوح" : "مغلق"}
                    />
                    <span className="etra-field__hint">{hint}</span>
                  </div>
                );
              }

              return (
                <InputField
                  key={setting.key}
                  id={`setting-${setting.key}`}
                  label={setting.label}
                  type={setting.key === "guidance.reviews.responseHours" || typeof setting.value === "number" ? "number" : "text"}
                  value={String(draft[setting.key] ?? setting.value ?? "")}
                  onChange={(e) =>
                    setDraft({ ...draft, [setting.key]: e.target.value })
                  }
                  hint={hint}
                />
              );
            })}
          </div>
        </Card>
        );
      })}

      {!settings.length ? (
        <AdminEmpty text="تعذّر تحميل الإعدادات — تأكد من صلاحيات الإدارة." />
      ) : null}
    </Container>
  );
}
