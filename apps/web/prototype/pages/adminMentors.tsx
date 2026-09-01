import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { ImageUploader } from "../components/ImageUploader/ImageUploader";
import { InputField, TextAreaField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { Table } from "../components/Table/Table";
import { backendErrorMessage, backendPatch } from "../lib/backendClient";
import { useBackendResource } from "../lib/useBackendResource";

/**
 * ملفّات المرشدين — ما يراه الزائر في صفحة «المرشدين» تُدبَره من هنا:
 * الاسم، الصورة، والنبذة. لا إنشاء حسابات من هذه الشاشة (ذلك من إدارة
 * المستخدمين) ولا صلاحيات — ملفّ العرض العام فقط.
 */

type MentorProfile = {
  id: string;
  fullName: string;
  email: string;
  avatarUrl: string | null;
  bio: string | null;
  status: string;
  /** طابع النشر في صفحة «مرشدو إترا» العامة — عدمي = غير منشور. */
  mentorPublishedAt: string | null;
};

const NO_MENTORS: MentorProfile[] = [];

export function AdminMentors() {
  const mentorsResource = useBackendResource<MentorProfile[]>({
    path: "/users/admin/mentors",
    initial: NO_MENTORS,
    isEmpty: (rows) => rows.length === 0,
    errorMessage: "تعذّر تحميل المرشدين.",
  });
  const mentors = mentorsResource.data;

  const [editingId, setEditingId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [avatarUrl, setAvatarUrl] = useState("");
  const [bio, setBio] = useState("");
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [publishBusyId, setPublishBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  /**
   * النشر قرارٌ صريح: المرشد لا يظهر للزائر لمجرّد ارتباطه بمعسكر منشور.
   */
  async function togglePublished(mentor: MentorProfile) {
    const publish = mentor.mentorPublishedAt === null;
    setPublishBusyId(mentor.id);
    setError(null);
    setNotice(null);
    try {
      await backendPatch(`/users/admin/${mentor.id}/mentor-visibility`, {
        published: publish,
      });
      setNotice(
        publish
          ? `نُشر ${mentor.fullName} في صفحة المرشدين.`
          : `سُحب ${mentor.fullName} من صفحة المرشدين.`,
      );
      mentorsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر تغيير حالة النشر."));
    } finally {
      setPublishBusyId(null);
    }
  }

  function openEdit(mentor: MentorProfile) {
    setEditingId(mentor.id);
    setFullName(mentor.fullName);
    setAvatarUrl(mentor.avatarUrl ?? "");
    setBio(mentor.bio ?? "");
    setError(null);
    setNotice(null);
  }

  function closeEdit() {
    setEditingId(null);
    setAvatarBusy(false);
  }

  async function save() {
    if (!editingId) return;
    if (fullName.trim().length < 3) {
      setError("الاسم ٣ أحرف فأكثر.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await backendPatch(`/users/admin/${editingId}/profile`, {
        fullName: fullName.trim(),
        bio: bio.trim(),
        avatarUrl: avatarUrl.trim(),
      });
      setNotice("حُفظ الملف وسيظهر للزائر في صفحة المرشدين.");
      closeEdit();
      mentorsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ الملف."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Container>
      <PageHeader
        title="المرشدون"
        subtitle="الاسم والصورة والنبذة كما تظهر للزائر. لا يظهر مرشد في الصفحة العامة حتى تنشره من هنا."
      />

      {error ? (
        <p
          className="etra-small"
          role="alert"
          style={{ fontWeight: 700, color: "var(--etra-error, #b91c1c)" }}
        >
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="etra-small" role="status" style={{ fontWeight: 700 }}>
          {notice}
        </p>
      ) : null}

      {editingId ? (
        <Card style={{ marginBottom: 16, display: "grid", gap: 12 }}>
          <h3 className="etra-h4" style={{ margin: 0 }}>
            تعديل ملف المرشد
          </h3>
          <InputField
            id="mentor-name"
            label="الاسم الكامل"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
          />
          <ImageUploader
            label="صورة المرشد"
            spec="avatar"
            value={avatarUrl || null}
            onChange={(url) => setAvatarUrl(url ?? "")}
            onBusyChange={setAvatarBusy}
            disabled={busy}
          />
          <TextAreaField
            id="mentor-bio"
            label="نبذة عن المرشد"
            rows={4}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder="مهندس ذكاء اصطناعي، يقود معسكرات تطبيقية…"
            hint="سطر أو سطران يظهران تحت اسمه في الصفحة العامة — اتركه فارغاً ليُعرض سطر معسكراته."
          />
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              variant="primary"
              onClick={() => void save()}
              disabled={busy || avatarBusy}
            >
              {busy ? "جارٍ الحفظ…" : "حفظ الملف"}
            </Button>
            <Button variant="ghost" onClick={closeEdit} disabled={busy}>
              إلغاء
            </Button>
            {avatarBusy ? (
              <p role="status" style={{ alignSelf: "center", margin: 0, fontSize: 13 }}>
                أنهِ اعتماد الصورة أولاً.
              </p>
            ) : null}
          </div>
        </Card>
      ) : null}

      <DashboardResourceState
        state={mentorsResource}
        emptyTitle="لا يوجد مرشدون بعد"
        emptyDescription="عند قبول طلب انضمام مرشد يظهر ملفّه هنا لتكميل صورته ونبذته."
        onRetry={mentorsResource.retry}
      >
        {() => (
          <Table
            rowKey={(row) => row.id}
            rows={mentors}
            columns={[
              {
                key: "mentor",
                header: "المرشد",
                render: (row) => (
                  <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                    {row.avatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={row.avatarUrl}
                        alt=""
                        width={40}
                        height={40}
                        style={{ borderRadius: 8, objectFit: "cover" }}
                      />
                    ) : (
                      <span
                        aria-hidden
                        style={{
                          width: 40,
                          height: 40,
                          display: "grid",
                          placeItems: "center",
                          borderRadius: 8,
                          background: "var(--color-primary, #5234b7)",
                          color: "#fff",
                          fontWeight: 800,
                          fontSize: 13,
                        }}
                      >
                        {row.fullName.slice(0, 2)}
                      </span>
                    )}
                    <div style={{ display: "grid", gap: 2 }}>
                      <strong>{row.fullName}</strong>
                      <span className="etra-small" dir="ltr">
                        {row.email}
                      </span>
                    </div>
                  </div>
                ),
              },
              {
                key: "bio",
                header: "النبذة",
                render: (row) =>
                  row.bio ? (
                    <span className="etra-small">{row.bio}</span>
                  ) : (
                    <span className="etra-small" style={{ opacity: 0.6 }}>
                      بلا نبذة بعد
                    </span>
                  ),
              },
              {
                key: "published",
                header: "في صفحة المرشدين",
                render: (row) =>
                  row.mentorPublishedAt ? (
                    <span className="etra-small" style={{ fontWeight: 700 }}>
                      منشور
                    </span>
                  ) : (
                    <span className="etra-small" style={{ opacity: 0.6 }}>
                      غير منشور
                    </span>
                  ),
              },
              {
                key: "actions",
                header: "",
                render: (row) => (
                  <div style={{ display: "flex", gap: 8 }}>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => void togglePublished(row)}
                      disabled={publishBusyId === row.id}
                    >
                      {publishBusyId === row.id
                        ? "…"
                        : row.mentorPublishedAt
                          ? "اسحب من الصفحة"
                          : "انشر في الصفحة"}
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => openEdit(row)}>
                      تعديل الملف
                    </Button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </DashboardResourceState>
    </Container>
  );
}
