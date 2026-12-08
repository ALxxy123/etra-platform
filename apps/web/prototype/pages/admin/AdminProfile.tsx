import { useEffect, useState } from "react";
import { Avatar } from "../../components/Avatar/Avatar";
import { Badge } from "../../components/Badge/Badge";
import { Button } from "../../components/Button/Button";
import { Card } from "../../components/Card/Card";
import { Container } from "../../components/Container/Container";
import { ImageUploader } from "../../components/ImageUploader/ImageUploader";
import { InputField } from "../../components/InputField/InputField";
import { PageHeader } from "../../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../../components/ResourceState/ResourceState";
import { backendErrorMessage, backendPatch } from "../../lib/backendClient";
import { updateBackendUser } from "../../lib/cartStorage";
import { useBackendResource } from "../../lib/useBackendResource";
import "../accountSecurity.css";

type AdminProfileData = {
  id: string;
  fullName: string;
  email: string;
  avatarUrl?: string | null;
};

const EMPTY_PROFILE: AdminProfileData = {
  id: "",
  fullName: "",
  email: "",
  avatarUrl: null,
};

/**
 * ملف الأدمن الشخصي: الاسم وصورة الحساب.
 *
 * صورة الأدمن تظهر لغيره — كاتباً في المدوّنة، ومُرسِلاً في محادثات الطلاب
 * والسفراء، ومشاركاً في البث — وكانت لا تُملأ إلا بالدخول بقوقل.
 *
 * الحفظ يرسل الاسم والصورة فقط: الجوال والنبذة `undefined` فيتجاهلهما
 * `PATCH /users/me` ولا يمحوهما.
 */
export function AdminProfile() {
  const profile = useBackendResource<AdminProfileData>({
    path: "/users/me",
    initial: EMPTY_PROFILE,
    isEmpty: (value) => !value.id,
    errorMessage: "تعذّر تحميل بيانات الحساب",
  });
  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (profile.status !== "success") return;
    setFullName(profile.data.fullName);
    setAvatarUrl(profile.data.avatarUrl ?? null);
  }, [profile.data, profile.status]);

  async function saveProfile() {
    if (fullName.trim().length < 3) {
      setActionError("الاسم مطلوب (٣ أحرف على الأقل)");
      return;
    }
    setBusy(true);
    setSaved(false);
    setActionError("");
    try {
      const updated = await backendPatch<AdminProfileData>("/users/me", {
        fullName: fullName.trim(),
        // فارغة لا `undefined`: الباكند يتجاهل `undefined` فلا تُمحى صورة.
        avatarUrl: avatarUrl ?? "",
      });
      updateBackendUser({
        fullName: updated.fullName,
        avatarUrl: updated.avatarUrl ?? null,
      });
      setFullName(updated.fullName);
      setAvatarUrl(updated.avatarUrl ?? null);
      setSaved(true);
    } catch (error) {
      setActionError(backendErrorMessage(error, "تعذّر حفظ بيانات الحساب"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader
        title="ملفي الشخصي"
        subtitle="اسمك وصورتك كما يراهما الطلاب والمرشدون في المحادثات والمدوّنة والبث."
      />
      <DashboardResourceState
        state={profile}
        emptyTitle="تعذّر العثور على بيانات الحساب"
        onRetry={profile.retry}
      >
        {(data) => (
          <Card className="account-security__card">
            <div className="account-security__head">
              <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                <Avatar
                  name={fullName || data.fullName}
                  src={avatarUrl ?? undefined}
                  size="xl"
                  viewable
                  caption="إدارة منصة إترا"
                />
                <div>
                  <h2 className="etra-h4">{fullName || data.fullName}</h2>
                  <p className="etra-small" dir="ltr" style={{ textAlign: "end" }}>
                    {data.email}
                  </p>
                </div>
              </div>
              <Badge tone="brand">حساب أدمن</Badge>
            </div>

            <ImageUploader
              label="صورة الحساب"
              spec="avatar"
              value={avatarUrl}
              onChange={(url) => {
                setAvatarUrl(url);
                setSaved(false);
              }}
              onBusyChange={setAvatarBusy}
            />

            <InputField
              label="الاسم"
              value={fullName}
              onChange={(event) => {
                setFullName(event.target.value);
                setSaved(false);
              }}
            />

            {actionError ? (
              <p role="alert" className="account-security__error">
                {actionError}
              </p>
            ) : null}
            {saved ? (
              <p role="status" className="etra-small">
                تم حفظ التغييرات.
              </p>
            ) : null}

            <div className="account-security__actions">
              <Button
                variant="primary"
                disabled={busy || avatarBusy}
                onClick={saveProfile}
              >
                {busy
                  ? "جارٍ الحفظ…"
                  : avatarBusy
                    ? "اعتمد الصورة أولاً"
                    : "حفظ التغييرات"}
              </Button>
            </div>
          </Card>
        )}
      </DashboardResourceState>
    </Container>
  );
}
