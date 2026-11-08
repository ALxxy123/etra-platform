import { useCallback, useEffect, useState } from "react";
import { Check, ClipboardList, Copy, DoorOpen, Link2, Mail, MessageCircle, RefreshCw, Share2, Users } from "lucide-react";
import { Modal } from "../../../components/Modal/Modal";
import { backendErrorMessage, backendPost } from "../../../lib/backendClient";
import type { RoomStatus } from "../../../lib/liveClassroom";
import {
  absoluteLink,
  copyToClipboard,
  fetchShareLink,
  invitationText,
  mailHref,
  resetShareLink,
  whatsappHref,
  type MeetingShareLink,
} from "../../../lib/meetingShare";
import "./admin-meetings.css";
import "./admin-share.css";

/**
 * The meeting's permanent link, Google Meet style: copy it any time and send
 * it to anyone. Admin only — the server refuses every other role.
 */
export function MeetingShareCard({ meeting, onStatus }: { meeting: RoomStatus; onStatus: (next: RoomStatus) => void }) {
  const id = meeting.id!;
  const [link, setLink] = useState<MeetingShareLink | null>(null);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"link" | "text" | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setError("");
    fetchShareLink(id)
      .then(setLink)
      .catch((failure) => setError(backendErrorMessage(failure, "تعذّر تجهيز رابط الاجتماع")));
  }, [id]);
  useEffect(load, [load]);

  const url = link ? absoluteLink(link.path) : "";
  const text = link ? invitationText({ title: meeting.title, url, startAt: meeting.startAt, state: meeting.state }) : "";

  async function copy(kind: "link" | "text") {
    const ok = await copyToClipboard(kind === "link" ? url : text);
    if (!ok) return setError("تعذّر النسخ تلقائياً؛ حدّد الرابط وانسخه يدوياً.");
    setCopied(kind);
    setTimeout(() => setCopied(null), 1800);
  }

  async function share() {
    const nav = navigator as Navigator & { share?: (data: ShareData) => Promise<void> };
    try {
      await nav.share?.({ title: meeting.title, text, url });
    } catch {
      // Cancelled by the user: nothing to report.
    }
  }

  async function reset() {
    setConfirmReset(false);
    setError("");
    try {
      setLink(await resetShareLink(id));
    } catch (failure) {
      setError(backendErrorMessage(failure, "تعذّر إنشاء رابط جديد"));
    }
  }

  async function access(change: { allowGuests?: boolean; lobbyEnabled?: boolean }) {
    setSaving(true);
    setError("");
    try {
      onStatus(await backendPost<RoomStatus>(`/live-meetings/${id}/access`, change));
      load();
    } catch (failure) {
      setError(backendErrorMessage(failure, "تعذّر تغيير إعدادات الدخول"));
    } finally {
      setSaving(false);
    }
  }

  const canNativeShare = typeof navigator !== "undefined" && "share" in navigator;
  const lobby = meeting.lobbyEnabled ?? true;
  const guests = meeting.allowGuests ?? false;
  return (
    <section className="live-share" aria-labelledby="share-title">
      <header className="live-share__head">
        <span className="live-share__icon" aria-hidden><Link2 size={20} /></span>
        <div>
          <h2 id="share-title">رابط الاجتماع</h2>
          <p className="live-muted">انسخه وأرسله لمن تريد. يبقى صالحاً حتى ينتهي الاجتماع، ويمكنك نسخه مجدداً في أي وقت.</p>
        </div>
      </header>

      {link ? (
        <>
          <div className="live-share__link">
            <code dir="ltr" title={url}>{url}</code>
            <button type="button" className="live-btn live-btn--primary" onClick={() => void copy("link")}>
              {copied === "link" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied === "link" ? "نُسخ" : "نسخ الرابط"}
            </button>
          </div>
          <div className="live-share__actions">
            <button type="button" className="live-chip" onClick={() => void copy("text")}>
              {copied === "text" ? <Check size={14} aria-hidden /> : <ClipboardList size={14} aria-hidden />} {copied === "text" ? "نُسخت الدعوة" : "نسخ الدعوة كاملة"}
            </button>
            <a className="live-chip" href={whatsappHref(text)} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} aria-hidden /> واتساب</a>
            <a className="live-chip" href={mailHref(`دعوة: ${meeting.title}`, text)}><Mail size={14} aria-hidden /> بريد</a>
            {canNativeShare ? (
              <button type="button" className="live-chip" onClick={() => void share()}><Share2 size={14} aria-hidden /> مشاركة</button>
            ) : null}
            <button type="button" className="live-chip live-chip--danger" onClick={() => setConfirmReset(true)}><RefreshCw size={14} aria-hidden /> رابط جديد</button>
          </div>
          <p className="live-muted live-share__meta">
            استُخدم {link.useCount.toLocaleString("ar-SA")} مرة · صالح حتى {new Date(link.expiresAt).toLocaleString("ar-SA", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}
          </p>
        </>
      ) : !error ? (
        <p className="live-muted" role="status">جارٍ تجهيز الرابط…</p>
      ) : null}

      <div className="live-share__policy" role="group" aria-label="من يستطيع الدخول بالرابط">
        <h3>من يستطيع الدخول بالرابط؟</h3>
        <div className="live-segment" role="radiogroup" aria-label="طريقة الدخول">
          <button type="button" role="radio" aria-checked={lobby} disabled={saving} onClick={() => !lobby && void access({ lobbyEnabled: true })}>
            <DoorOpen size={16} aria-hidden /> يطلب الإذن
          </button>
          <button type="button" role="radio" aria-checked={!lobby} disabled={saving} onClick={() => lobby && void access({ lobbyEnabled: false })}>
            <Users size={16} aria-hidden /> دخول مباشر
          </button>
        </div>
        <p className="live-muted">
          {lobby
            ? "من يفتح الرابط ينتظر في غرفة الانتظار حتى تقبله أنت أو المضيف. المدعوون بالاسم يدخلون مباشرة دائماً."
            : "أي صاحب حساب إترا يفتح الرابط يدخل مباشرة بلا انتظار."}
        </p>
        <label className={`live-check ${link?.guestsAvailable === false ? "live-check--disabled" : ""}`}>
          <input
            type="checkbox"
            checked={guests}
            disabled={saving || link?.guestsAvailable === false}
            onChange={(e) => void access({ allowGuests: e.target.checked })}
          />
          <span>
            السماح لمن ليس لديه حساب إترا بطلب الدخول باسمه (ينتظر موافقتك دائماً)
            {link?.guestsAvailable === false ? <span className="live-muted"> — معطّل على مستوى المنصة؛ يلزم من يدخل حساب إترا.</span> : null}
          </span>
        </label>
      </div>

      {error ? <p className="live-error" role="alert">{error}</p> : null}

      <Modal
        open={confirmReset}
        title="إنشاء رابط جديد؟"
        onClose={() => setConfirmReset(false)}
        footer={
          <div className="live-actions">
            <button type="button" className="live-btn live-btn--ghost" onClick={() => setConfirmReset(false)}>إلغاء</button>
            <button type="button" className="live-btn live-btn--danger" onClick={() => void reset()}>نعم، رابط جديد</button>
          </div>
        }
      >
        <p>يتوقف الرابط الحالي فوراً لكل من لم يدخل بعد. من دخل فعلاً يبقى حتى توقفه أنت. استعمل هذا إن وصل الرابط لمن لا تريد.</p>
      </Modal>
    </section>
  );
}
