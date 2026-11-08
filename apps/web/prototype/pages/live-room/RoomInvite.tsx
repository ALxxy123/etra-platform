// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useEffect, useState } from "react";
import { Check, ClipboardList, Copy, Link2, MessageCircle, X } from "lucide-react";
import { backendErrorMessage } from "../../lib/backendClient";
import { readEtraRole } from "../../lib/cartStorage";
import type { RoomStatus } from "../../lib/liveClassroom";
import { absoluteLink, copyToClipboard, fetchShareLink, invitationText, whatsappHref } from "../../lib/meetingShare";
import "./room-invite.css";

/** Only platform admins get the permanent link (the server refuses everyone else). */
export function canShareMeeting(status: RoomStatus, kind: "CLASSROOM" | "MEETING") {
  return kind === "MEETING" && status.canManage && !!status.id && readEtraRole() === "admin";
}

/** "Add people" from inside the room: copy the meeting link or the full invitation. */
export function RoomInvite({ status, compact = false, onClose }: { status: RoomStatus; compact?: boolean; onClose?: () => void }) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  const [copied, setCopied] = useState<"link" | "text" | null>(null);
  useEffect(() => {
    let active = true;
    fetchShareLink(status.id!)
      .then((link) => active && setUrl(absoluteLink(link.path)))
      .catch((failure) => active && setError(backendErrorMessage(failure, "تعذّر تجهيز رابط الاجتماع")));
    return () => {
      active = false;
    };
  }, [status.id]);
  const text = url ? invitationText({ title: status.title, url, startAt: status.startAt, state: status.state }) : "";
  async function copy(kind: "link" | "text") {
    if (!(await copyToClipboard(kind === "link" ? url : text))) return setError("تعذّر النسخ تلقائياً؛ حدّد الرابط وانسخه يدوياً.");
    setCopied(kind);
    setTimeout(() => setCopied(null), 1800);
  }
  return (
    <section className={`room-invite ${compact ? "room-invite--compact" : ""}`} aria-label="دعوة أشخاص">
      <header className="room-invite__head">
        <Link2 size={16} aria-hidden />
        <strong>{compact ? "دعوة أشخاص" : "اجتماعك جاهز"}</strong>
        {onClose ? (
          <button type="button" className="room-invite__close" aria-label="إغلاق" onClick={onClose}>
            <X size={16} aria-hidden />
          </button>
        ) : null}
      </header>
      {!compact ? <p className="room-muted">أرسل هذا الرابط لمن تريد انضمامه. من ليس مدعواً ينتظر موافقتك.</p> : null}
      {url ? (
        <>
          <div className="room-invite__link">
            <code dir="ltr" title={url}>{url}</code>
            <button type="button" className="room-btn room-btn--primary room-invite__copy" onClick={() => void copy("link")}>
              {copied === "link" ? <Check size={16} aria-hidden /> : <Copy size={16} aria-hidden />} {copied === "link" ? "نُسخ" : "نسخ"}
            </button>
          </div>
          <div className="room-invite__actions">
            <button type="button" className="room-chip" onClick={() => void copy("text")}>
              {copied === "text" ? <Check size={14} aria-hidden /> : <ClipboardList size={14} aria-hidden />} {copied === "text" ? "نُسخت" : "نسخ الدعوة"}
            </button>
            <a className="room-chip" href={whatsappHref(text)} target="_blank" rel="noopener noreferrer"><MessageCircle size={14} aria-hidden /> واتساب</a>
          </div>
        </>
      ) : !error ? (
        <p className="room-muted" role="status">جارٍ تجهيز الرابط…</p>
      ) : null}
      {error ? <p className="room-muted" role="alert">{error}</p> : null}
    </section>
  );
}
