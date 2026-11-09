// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useState } from "react";
import { BarChart3, Check, Lock, Plus, Trash2, Vote, X } from "lucide-react";
import { backendErrorMessage } from "../../lib/backendClient";
import type { RoomPoll } from "../../lib/liveClassroom";
import type { RoomApi } from "./roomApi";
import "./room-polls.css";

type Notify = (text: string, tone?: "info" | "warn") => void;

const MAX_OPTIONS = 6;

export function percent(count: number, total: number) {
  return total ? Math.round((count / total) * 100) : 0;
}

/** Results are shown after you vote, when the poll closes, and always to the host. */
export function resultsVisible(poll: RoomPoll, canManage: boolean) {
  return canManage || poll.status === "CLOSED" || (poll.myVote !== undefined && poll.myVote !== null);
}

export function PollCard({
  poll,
  api,
  canManage,
  notify,
  onPoll,
}: {
  poll: RoomPoll;
  api: RoomApi;
  canManage: boolean;
  notify: Notify;
  onPoll: (poll: RoomPoll) => void;
}) {
  const [busy, setBusy] = useState(false);
  const open = poll.status === "OPEN";
  const showResults = resultsVisible(poll, canManage);
  const leader = Math.max(...poll.counts);

  async function vote(option: number) {
    if (!open || busy) return;
    setBusy(true);
    try {
      onPoll(await api.vote(poll.id, option));
    } catch (error) {
      notify(backendErrorMessage(error, "تعذّر تسجيل صوتك"), "warn");
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    setBusy(true);
    try {
      onPoll(await api.closePoll(poll.id));
    } catch (error) {
      notify(backendErrorMessage(error, "تعذّر إنهاء التصويت"), "warn");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={`room-poll ${open ? "room-poll--open" : "room-poll--closed"}`} aria-label={`تصويت: ${poll.question}`}>
      <header className="room-poll__head">
        <span className="room-poll__badge">
          {open ? <Vote size={14} aria-hidden /> : <Lock size={14} aria-hidden />} {open ? "تصويت جارٍ" : "انتهى التصويت"}
        </span>
        <span className="room-muted">{poll.total.toLocaleString("ar-SA")} صوت</span>
      </header>
      <h4 className="room-poll__question">{poll.question}</h4>
      <ol className="room-poll__options">
        {poll.options.map((option, index) => {
          const mine = poll.myVote === index;
          const share = percent(poll.counts[index] ?? 0, poll.total);
          const winner = !open && poll.total > 0 && (poll.counts[index] ?? 0) === leader;
          return (
            <li key={index}>
              <button
                type="button"
                className={`room-poll__option ${mine ? "room-poll__option--mine" : ""} ${winner ? "room-poll__option--winner" : ""}`}
                disabled={!open || busy}
                aria-pressed={mine}
                onClick={() => void vote(index)}
              >
                {showResults ? <span className="room-poll__bar" style={{ width: `${share}%` }} aria-hidden /> : null}
                <span className="room-poll__label">
                  {mine ? <Check size={14} aria-hidden /> : <span className="room-poll__dot" aria-hidden />}
                  {option}
                </span>
                {showResults ? <span className="room-poll__share">{share.toLocaleString("ar-SA")}٪</span> : null}
              </button>
            </li>
          );
        })}
      </ol>
      <footer className="room-poll__foot">
        <span className="room-muted">
          {open
            ? poll.myVote !== null && poll.myVote !== undefined
              ? "يمكنك تغيير اختيارك ما دام التصويت مفتوحاً."
              : showResults
                ? "النتائج تظهر لك مباشرة بصفتك المضيف. لا أحد يرى من صوّت لماذا."
                : "صوّت لتظهر لك النتائج. لا يرى أحد اختيارك."
            : "النتائج النهائية."}
        </span>
        {canManage && open ? (
          <button type="button" className="room-chip" disabled={busy} onClick={() => void close()}>
            <Lock size={14} aria-hidden /> إنهاء التصويت
          </button>
        ) : null}
      </footer>
    </section>
  );
}

export function PollComposer({ api, notify, onPoll, onClose }: { api: RoomApi; notify: Notify; onPoll: (poll: RoomPoll) => void; onClose: () => void }) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);
  const [busy, setBusy] = useState(false);
  const filled = options.map((o) => o.trim()).filter(Boolean);
  const duplicate = new Set(filled.map((o) => o.toLocaleLowerCase("ar"))).size !== filled.length;
  const ready = question.trim().length >= 3 && filled.length >= 2 && !duplicate;

  async function submit() {
    if (!ready || busy) return;
    setBusy(true);
    try {
      onPoll(await api.createPoll(question.trim(), filled));
      onClose();
    } catch (error) {
      notify(backendErrorMessage(error, "تعذّر إنشاء التصويت"), "warn");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="room-poll room-poll-composer"
      aria-label="تصويت جديد"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header className="room-poll__head">
        <span className="room-poll__badge"><BarChart3 size={14} aria-hidden /> تصويت جديد</span>
        <button type="button" className="room-chip" aria-label="إلغاء" onClick={onClose}><X size={14} aria-hidden /></button>
      </header>
      <label className="room-field">
        <span>السؤال</span>
        <input value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} placeholder="مثال: هل الشرح واضح حتى الآن؟" autoFocus />
      </label>
      <div className="room-poll-composer__options">
        {options.map((option, index) => (
          <div key={index} className="room-poll-composer__row">
            <input
              value={option}
              onChange={(e) => setOptions((list) => list.map((o, i) => (i === index ? e.target.value : o)))}
              maxLength={80}
              placeholder={`الخيار ${(index + 1).toLocaleString("ar-SA")}`}
              aria-label={`الخيار ${index + 1}`}
            />
            {options.length > 2 ? (
              <button type="button" className="room-chip" aria-label={`حذف الخيار ${index + 1}`} onClick={() => setOptions((list) => list.filter((_, i) => i !== index))}>
                <Trash2 size={14} aria-hidden />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      <div className="room-poll-composer__quick">
        {options.length < MAX_OPTIONS ? (
          <button type="button" className="room-chip" onClick={() => setOptions((list) => [...list, ""])}>
            <Plus size={14} aria-hidden /> خيار آخر
          </button>
        ) : null}
        <button type="button" className="room-chip" onClick={() => setOptions(["نعم", "لا"])}>نعم / لا</button>
        <button type="button" className="room-chip" onClick={() => setOptions(["واضح", "إلى حد ما", "غير واضح"])}>مدى الوضوح</button>
      </div>
      {duplicate ? <p className="room-error" role="alert">الخيارات مكرّرة.</p> : null}
      <button type="submit" className="room-btn room-btn--primary" disabled={!ready || busy}>
        <Vote size={16} aria-hidden /> {busy ? "جارٍ النشر…" : "نشر التصويت للجميع"}
      </button>
      <p className="room-hint">يُغلق أي تصويت مفتوح عند نشر الجديد. يرى المشاركون النتائج بعد أن يصوّتوا.</p>
    </form>
  );
}

/** Merge a poll update; a room broadcast has no `myVote`, so keep the one we know. */
export function mergePoll(list: RoomPoll[], incoming: RoomPoll): RoomPoll[] {
  const existing = list.find((p) => p.id === incoming.id);
  const merged = { ...incoming, myVote: incoming.myVote !== undefined ? incoming.myVote : existing?.myVote };
  const next = existing ? list.map((p) => (p.id === incoming.id ? merged : p)) : [...list, merged];
  return next.slice(-20);
}
