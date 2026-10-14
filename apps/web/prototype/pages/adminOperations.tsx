import { useState } from "react";
import { Button } from "../components/Button/Button";
import { Card } from "../components/Card/Card";
import { Container } from "../components/Container/Container";
import { InputField } from "../components/InputField/InputField";
import { PageHeader } from "../components/PageHeader/PageHeader";
import { DashboardResourceState } from "../components/ResourceState/ResourceState";
import { backendErrorMessage, backendPut } from "../lib/backendClient";
import { useBackendResource } from "../lib/useBackendResource";
import { AnnouncementStudio } from "./admin/AnnouncementStudio";

export { AdminSupportTickets } from "./admin/SupportWorkspace";
export { TICKET_CATEGORY_LABELS } from "./admin/supportProfileModel";

// ──────────────────────────────── الإعلانات ────────────────────────────────

/*
 * الإعلانات والبثّ البريدي واجهتان للاستوديو نفسه: الإعلان يصل إشعاراً داخل
 * المنصة و/أو بريداً، والفرق بين المسارين القنوات الافتراضية لإعلانٍ جديد.
 */
export function AdminAnnouncements() {
  return (
    <AnnouncementStudio
      title="الإعلانات"
      subtitle="أعلن عن معسكراتك وجديد المنصة: صورة وزرّ ومعاينة حيّة، وتجربة إلى بريدك قبل الإرسال للجميع."
      defaults={{ notifyInApp: true, sendEmail: false }}
    />
  );
}

export function AdminEmailBroadcast() {
  return (
    <AnnouncementStudio
      title="البث البريدي"
      subtitle="حملات بريدية بتصميم إترا تصل مستخدمي المنصة — جرّبها على بريدك أولاً، ثم أرسلها الآن أو جدولها."
      defaults={{ notifyInApp: false, sendEmail: true }}
    />
  );
}

// ───────────────────────────── فلاتر الكلمات ─────────────────────────────

export function AdminWordFilters() {
  const [word, setWord] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wordsResource = useBackendResource<{ words: string[] }>({
    path: "/moderation/admin/banned-words",
    initial: { words: [] },
    isEmpty: () => false,
    errorMessage: "تعذّر تحميل فلاتر الكلمات.",
  });
  const data = wordsResource.data;

  async function save(words: string[]) {
    setBusy(true);
    setError(null);
    try {
      await backendPut("/moderation/admin/banned-words", { words });
      wordsResource.retry();
    } catch (err) {
      setError(backendErrorMessage(err, "تعذّر حفظ القائمة."));
    } finally {
      setBusy(false);
    }
  }

  function add() {
    const next = word.trim().toLowerCase();
    if (next.length < 2) {
      setError("الكلمة يجب أن تكون حرفين على الأقل.");
      return;
    }
    if (data.words.includes(next)) {
      setError("الكلمة موجودة في القائمة.");
      return;
    }
    setWord("");
    void save([...data.words, next]);
  }

  if (wordsResource.status !== "success") {
    return (
      <Container>
        <PageHeader title="فلاتر الكلمات" />
        <DashboardResourceState
          state={wordsResource}
          emptyTitle="لا توجد كلمات محظورة"
          onRetry={wordsResource.retry}
        >
          {() => null}
        </DashboardResourceState>
      </Container>
    );
  }

  return (
    <Container>
      <PageHeader title="فلاتر الكلمات" />
      <p className="etra-small" style={{ marginTop: 0 }}>
        أي تعليق في المدونة يحتوي إحدى هذه الكلمات يُرفض قبل حفظه. المطابقة
        تتجاهل التشكيل واختلاف الهمزات.
      </p>

      {error ? (
        <p className="etra-small" style={{ fontWeight: 700 }}>
          {error}
        </p>
      ) : null}

      <Card>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {data.words.length ? (
            data.words.map((item) => (
              <span
                key={item}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  border: "1px solid var(--border-default)",
                  borderRadius: 999,
                  padding: "4px 10px",
                }}
              >
                <span dir="auto">{item}</span>
                <button
                  type="button"
                  aria-label={`حذف ${item}`}
                  disabled={busy}
                  onClick={() => save(data.words.filter((w) => w !== item))}
                  style={{
                    border: 0,
                    background: "transparent",
                    cursor: "pointer",
                    fontWeight: 700,
                  }}
                >
                  ×
                </button>
              </span>
            ))
          ) : (
            <p className="etra-small" style={{ margin: 0, fontWeight: 700 }}>
              لا توجد كلمات محظورة بعد.
            </p>
          )}
        </div>

        <div
          style={{
            marginTop: 16,
            display: "flex",
            gap: 8,
            alignItems: "flex-end",
          }}
        >
          <InputField
            id="wf"
            label="إضافة كلمة"
            value={word}
            onChange={(e) => setWord(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") add();
            }}
          />
          <Button variant="primary" disabled={busy} onClick={add}>
            {busy ? "..." : "إضافة"}
          </Button>
        </div>
      </Card>
    </Container>
  );
}
