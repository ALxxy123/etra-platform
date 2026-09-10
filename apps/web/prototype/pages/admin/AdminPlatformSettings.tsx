import { useMemo, useState } from "react";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { InputField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { backendErrorMessage, backendPatch } from "../../lib/backendClient";
import { formatArNumber } from "../../lib/formatAr";
import { useBackendResource } from "../../lib/useBackendResource";
import "../admin-tables.css";
import { AdminEmpty } from "./shared";

type AdminSetting = {
  key: string;
  label: string;
  group: string;
  isPublic: boolean;
  value: string | number;
  defaultValue: string | number;
};

const EMPTY_SETTINGS: AdminSetting[] = [];

const SETTING_GROUP_LABELS: Record<string, string> = {
  store: "المتجر",
  finance: "التوزيع المالي",
  invoice: "الفوترة",
};

export function AdminPlatformSettings() {
  const [draft, setDraft] = useState<Record<string, string>>({});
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
      if (setting.group === "plans") continue;
      const list = byGroup.get(setting.group) ?? [];
      list.push(setting);
      byGroup.set(setting.group, list);
    }
    return [...byGroup.entries()];
  }, [settings]);

  const dirtyKeys = Object.keys(draft).filter((key) => {
    const setting = settings.find((s) => s.key === key);
    return setting !== undefined && draft[key] !== String(setting.value);
  });

  async function save() {
    setBusy(true);
    setError(null);
    setSaved(false);
    try {
      const patch: Record<string, string | number> = {};
      for (const key of dirtyKeys) {
        const setting = settings.find((s) => s.key === key);
        if (!setting) continue;
        const raw = draft[key] ?? "";
        patch[key] = typeof setting.value === "number" ? Number(raw) : raw;
      }
      await backendPatch("/settings/admin", patch);
      setDraft({});
      setSaved(true);
      settingsResource.retry();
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

      {groups.map(([group, items]) => (
        <Card key={group} style={{ marginBottom: 16 }}>
          <h2 className="etra-h4">{SETTING_GROUP_LABELS[group] ?? group}</h2>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              gap: 12,
              marginTop: 12,
            }}
          >
            {items.map((setting) => (
              <InputField
                key={setting.key}
                id={`setting-${setting.key}`}
                label={setting.label}
                type={typeof setting.value === "number" ? "number" : "text"}
                value={draft[setting.key] ?? String(setting.value)}
                onChange={(e) =>
                  setDraft({ ...draft, [setting.key]: e.target.value })
                }
                hint={setting.isPublic ? "يظهر للزوار" : "داخلي"}
              />
            ))}
          </div>
        </Card>
      ))}

      {!settings.length ? (
        <AdminEmpty text="تعذّر تحميل الإعدادات — تأكد من صلاحيات الإدارة." />
      ) : null}
    </Container>
  );
}
