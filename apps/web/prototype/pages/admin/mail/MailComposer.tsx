import { useEffect, useState } from "react";
import { Button } from "../../../components/Button/Button";
import {
  InputField,
  TextAreaField,
} from "../../../components/InputField/InputField";
import { Modal } from "../../../components/Modal/Modal";
import {
  backendErrorMessage,
  backendPatch,
  backendPost,
} from "../../../lib/backendClient";
import { MailPreview } from "./MailPreview";
import {
  draftProblem,
  recipientAddition,
  PRESETS,
  validEmail,
  type MailDraft,
  type MailRow,
  type MailSettings,
} from "./mailWorkspaceModel";

type Props = {
  initial: MailDraft;
  row: MailRow | null;
  settings: MailSettings | null;
  onDirty: (dirty: boolean) => void;
  onBusy: (busy: boolean) => void;
  onSaved: (row: MailRow) => void;
  onQueued: (row: MailRow) => void;
  onClose: () => void;
};
export function MailComposer({
  initial,
  row,
  settings,
  onDirty,
  onBusy,
  onSaved,
  onQueued,
  onClose,
}: Props) {
  const [draft, setDraft] = useState(initial);
  const [saved, setSaved] = useState(row);
  const [baseline, setBaseline] = useState(JSON.stringify(initial));
  const [recipientInput, setRecipientInput] = useState("");
  const [recipientError, setRecipientError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [html, setHtml] = useState("");
  const [previewError, setPreviewError] = useState("");
  const [previewLoading, setPreviewLoading] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [testOpen, setTestOpen] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const dirty =
    JSON.stringify(draft) !== baseline || Boolean(recipientInput.trim());
  useEffect(() => {
    onDirty(dirty);
  }, [dirty, onDirty]);
  useEffect(() => {
    onBusy(busy);
    return () => onBusy(false);
  }, [busy, onBusy]);
  useEffect(() => {
    let current = true;
    setHtml("");
    setPreviewError("");
    setPreviewLoading(true);
    const timer = window.setTimeout(() => {
      backendPost<{ html: string }>("/mail-workspace/preview", draft)
        .then((result) => {
          if (current) setHtml(result.html);
        })
        .catch((err) => {
          if (current)
            setPreviewError(backendErrorMessage(err, "تعذرت معاينة الرسالة"));
        })
        .finally(() => {
          if (current) setPreviewLoading(false);
        });
    }, 450);
    return () => {
      current = false;
      window.clearTimeout(timer);
    };
  }, [draft]);
  function change(key: keyof Omit<MailDraft, "recipients">, value: string) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setNotice("");
    setError("");
  }
  function addRecipients(value = recipientInput) {
    const result = recipientAddition(value, draft.recipients);
    setDraft((previous) => ({ ...previous, recipients: result.recipients }));
    setRecipientInput(result.pending);
    setRecipientError(result.error);
    setNotice("");
    return !result.error;
  }
  async function save(): Promise<MailRow | null> {
    if (recipientInput.trim()) {
      setError("اضغط «إضافة» لإدراج العناوين المكتوبة، ثم احفظ الرسالة.");
      return null;
    }
    const problem = draftProblem(draft, false);
    if (problem) {
      setError(problem);
      return null;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = saved
        ? await backendPatch<MailRow>(`/mail-workspace/${saved.id}`, {
            draft,
            revision: saved.revision,
          })
        : await backendPost<MailRow>("/mail-workspace", draft);
      setSaved(result);
      setDraft(result.content);
      setBaseline(JSON.stringify(result.content));
      setNotice("حُفظت المسودة في اترا.");
      onSaved(result);
      return result;
    } catch (err) {
      setError(
        backendErrorMessage(err, "تعذر حفظ المسودة. تعديلاتك ما زالت هنا."),
      );
      return null;
    } finally {
      setBusy(false);
    }
  }
  async function prepareSend() {
    const problem = draftProblem(draft);
    if (problem || recipientInput.trim()) {
      setError(problem || "أضف العناوين المكتوبة أولًا.");
      return;
    }
    if (!settings?.configured) {
      setError("مزوّد البريد غير مهيأ. يمكنك حفظ المسودة الآن.");
      return;
    }
    const result = dirty || !saved ? await save() : saved;
    if (result) setConfirmSend(true);
  }
  async function send() {
    if (!saved || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await backendPost<MailRow>(
        `/mail-workspace/${saved.id}/send`,
        { revision: saved.revision },
      );
      setConfirmSend(false);
      onDirty(false);
      onQueued(result);
    } catch (err) {
      setConfirmSend(false);
      setError(
        backendErrorMessage(
          err,
          "تعذر تأكيد إضافة الرسالة للطابور. حدّث السجل قبل إعادة المحاولة.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  async function sendTest() {
    if (!validEmail(testEmail.trim().toLowerCase())) {
      setError("اكتب بريد تجربة صحيحًا.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await backendPost<{ status: string }>(
        "/mail-workspace/test",
        { draft, email: testEmail.trim().toLowerCase() },
      );
      setTestOpen(false);
      if (result.status === "SENT")
        setNotice("قَبِل المزوّد رسالة التجربة. راجع بريدك وتحقق من القالب.");
      else
        setError(
          result.status === "UNCERTAIN"
            ? "نتيجة التجربة غير مؤكدة؛ راجع بريدك قبل إعادة الإرسال."
            : "لم يقبل المزوّد رسالة التجربة.",
        );
    } catch (err) {
      setError(
        backendErrorMessage(
          err,
          "تعذر تأكيد التجربة؛ راجع بريدك قبل المحاولة مجددًا.",
        ),
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="etra-mail-compose">
      <div className="etra-mail-compose__top">
        <div>
          <span className="etra-mail-eyebrow">مراسلات اترا الرسمية</span>
          <h2>رسالة جديدة</h2>
        </div>
        <Button variant="ghost" disabled={busy} onClick={onClose}>
          إغلاق المحرر
        </Button>
      </div>
      <div className="etra-mail-compose__grid">
        <div className="etra-mail-editor">
          <div className="etra-mail-sender">
            <span>من</span>
            <strong dir="ltr">
              {settings?.sender || "جارٍ قراءة إعدادات المرسل…"}
            </strong>
            <small>هوية المرسل الرسمية</small>
          </div>
          <fieldset disabled={busy} className="etra-mail-fields">
            <legend className="etra-mail-sr">محتوى الرسالة والمستلمون</legend>
            <div className="etra-mail-recipient-head">
              <label htmlFor="mail-recipients">إلى</label>
              <small>{draft.recipients.length} / 100 مستلم</small>
            </div>
            <div className="etra-mail-recipients">
              {draft.recipients.map((email) => (
                <span className="etra-mail-chip" key={email}>
                  <span dir="ltr">{email}</span>
                  <button
                    type="button"
                    aria-label={`حذف ${email}`}
                    onClick={() =>
                      setDraft((previous) => ({
                        ...previous,
                        recipients: previous.recipients.filter(
                          (item) => item !== email,
                        ),
                      }))
                    }
                  >
                    ×
                  </button>
                </span>
              ))}
              <input
                id="mail-recipients"
                aria-describedby="mail-recipients-hint"
                autoComplete="off"
                inputMode="email"
                dir="ltr"
                placeholder="name@example.com"
                value={recipientInput}
                onChange={(e) => {
                  setRecipientInput(e.target.value);
                  setRecipientError("");
                }}
                onKeyDown={(e) => {
                  if (["Enter", ",", ";", "،", "؛"].includes(e.key)) {
                    e.preventDefault();
                    addRecipients();
                  }
                }}
                onPaste={(e) => {
                  const value = e.clipboardData.getData("text");
                  if (/[\s,;،؛]/.test(value)) {
                    e.preventDefault();
                    addRecipients(`${recipientInput} ${value}`);
                  }
                }}
              />
              <Button
                size="sm"
                variant="secondary"
                onClick={() => addRecipients()}
              >
                إضافة
              </Button>
            </div>
            <small id="mail-recipients-hint" className="etra-mail-muted">
              اكتب بريدًا واضغط إضافة، أو الصق قائمة عناوين. تصل نسخة مستقلة لكل
              شخص.
            </small>
            {recipientError && (
              <p className="etra-mail-error" role="alert">
                {recipientError}
              </p>
            )}
            <div
              className="etra-mail-presets"
              aria-label="بدايات جاهزة للرسالة"
            >
              <span>ابدأ بقالب</span>
              {PRESETS.map((preset) => (
                <button
                  key={preset.name}
                  type="button"
                  onClick={() => {
                    if (
                      (draft.body || draft.subject) &&
                      !window.confirm(
                        "استبدال الموضوع والمحتوى بالبداية المختارة؟",
                      )
                    )
                      return;
                    setDraft((previous) => ({
                      ...previous,
                      subject: preset.subject,
                      subtitle: preset.subtitle,
                      body: preset.body,
                    }));
                  }}
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <InputField
              label="موضوع الرسالة"
              placeholder="موضوع واضح يعبّر عن رسالتك"
              maxLength={200}
              value={draft.subject}
              onChange={(e) => change("subject", e.target.value)}
            />
            <InputField
              label="سطر المعاينة"
              hint="يظهر بجوار الموضوع في صندوق بريد المستلم."
              maxLength={200}
              value={draft.preheader}
              onChange={(e) => change("preheader", e.target.value)}
            />
            <InputField
              label="التحية أو اسم الجهة"
              placeholder="السادة / فريق الجهة المحترمين،"
              maxLength={200}
              value={draft.greeting}
              onChange={(e) => change("greeting", e.target.value)}
            />
            <TextAreaField
              label="نص الرسالة"
              placeholder="اكتب رسالتك هنا… الترويسة والتوقيع يضافان تلقائيًا."
              rows={10}
              maxLength={30000}
              value={draft.body}
              onChange={(e) => change("body", e.target.value)}
            />
            <details className="etra-mail-options">
              <summary>
                تفاصيل القالب وزر الإجراء <span>اختياري</span>
              </summary>
              <div>
                <InputField
                  label="وصف الترويسة"
                  maxLength={200}
                  value={draft.subtitle}
                  onChange={(e) => change("subtitle", e.target.value)}
                />
                <TextAreaField
                  label="الإجراء المطلوب"
                  rows={3}
                  maxLength={2000}
                  value={draft.actionText}
                  onChange={(e) => change("actionText", e.target.value)}
                />
                <InputField
                  label="نص الزر"
                  maxLength={100}
                  value={draft.ctaLabel}
                  onChange={(e) => change("ctaLabel", e.target.value)}
                />
                <InputField
                  label="رابط الزر"
                  type="url"
                  dir="ltr"
                  placeholder="https://etra.sa"
                  maxLength={2000}
                  value={draft.ctaUrl}
                  onChange={(e) => change("ctaUrl", e.target.value)}
                />
              </div>
            </details>
          </fieldset>
          {error && (
            <p role="alert" className="etra-mail-error">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="etra-mail-notice">
              {notice}
            </p>
          )}
          <div className="etra-mail-editor__footer">
            <div className="etra-mail-actions">
              <Button
                disabled={busy || !settings?.configured}
                onClick={() => void prepareSend()}
              >
                إرسال الرسالة
              </Button>
              <Button
                disabled={busy}
                variant="secondary"
                onClick={() => void save()}
              >
                {busy ? "جارٍ التنفيذ…" : "حفظ المسودة"}
              </Button>
              <Button
                disabled={
                  busy ||
                  !settings?.configured ||
                  !draft.subject.trim() ||
                  !draft.body.trim()
                }
                variant="ghost"
                onClick={() => {
                  setError("");
                  setTestOpen(true);
                }}
              >
                إرسال تجربة
              </Button>
            </div>
            <small>
              {dirty
                ? "تعديلات غير محفوظة"
                : saved
                  ? "المسودة محفوظة"
                  : "مسودة جديدة"}
            </small>
          </div>
        </div>
        <MailPreview
          html={html}
          loading={previewLoading}
          error={previewError}
        />
      </div>
      <Modal
        open={confirmSend}
        title="مراجعة الإرسال"
        onClose={() => {
          if (!busy) setConfirmSend(false);
        }}
        footer={
          <>
            <Button disabled={busy} onClick={() => void send()}>
              {busy
                ? "جارٍ تجهيز الإرسال…"
                : `إرسال إلى ${draft.recipients.length} مستلم`}
            </Button>
            <Button
              disabled={busy}
              variant="ghost"
              onClick={() => setConfirmSend(false)}
            >
              رجوع
            </Button>
          </>
        }
      >
        <p>
          ستُرسل «{draft.subject}» من <b dir="ltr">{settings?.sender}</b>.
        </p>
        <p>
          تصل كل رسالة بقالب اترا الرسمي، دون إظهار عناوين المستلمين الآخرين.
        </p>
        <div className="etra-mail-confirm-recipients" dir="ltr">
          {draft.recipients.join(", ")}
        </div>
      </Modal>
      <Modal
        open={testOpen}
        title="إرسال نسخة تجريبية"
        onClose={() => {
          if (!busy) setTestOpen(false);
        }}
        footer={
          <Button
            disabled={busy || !testEmail.trim()}
            onClick={() => void sendTest()}
          >
            {busy ? "جارٍ الإرسال…" : "إرسال التجربة"}
          </Button>
        }
      >
        <p>ستصل نسخة من المحتوى الحالي إلى هذا العنوان فقط.</p>
        <InputField
          label="بريد التجربة"
          type="email"
          dir="ltr"
          value={testEmail}
          disabled={busy}
          onChange={(e) => setTestEmail(e.target.value)}
        />
        {error && (
          <p role="alert" className="etra-mail-error">
            {error}
          </p>
        )}
      </Modal>
    </div>
  );
}
