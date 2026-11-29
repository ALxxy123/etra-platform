// Explicit React binding: the repository test transform (SWC) uses the classic JSX runtime.
import * as React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useParticipantPermissions, useParticipants } from "@livekit/components-react";
import { Track, type Participant } from "livekit-client";
import {
  BarChart3,
  Check,
  CircleHelp,
  Hand,
  Megaphone,
  Mic,
  MicOff,
  Monitor,
  MonitorUp,
  Send,
  ShieldBan,
  ShieldCheck,
  Trash2,
  UserMinus,
  Video,
  X,
} from "lucide-react";
import { ROLE_LABELS, type ChatMessage, type RaisedHand, type RoomPoll, type RoomStatus } from "../../lib/liveClassroom";
import { backendDelete, backendErrorMessage, backendPost } from "../../lib/backendClient";
import type { RoomApi } from "./roomApi";
import { QualityBars } from "./RoomStage";
import { ParticipantAvatar, avatarOf } from "./ParticipantAvatar";
import { RoomInvite, canShareMeeting } from "./RoomInvite";
import { PollCard, PollComposer } from "./RoomPolls";

type Notify = (text: string, tone?: "info" | "warn") => void;

/** LiveKit protocol TrackSource values in `permissions.canPublishSources`. */
export const SOURCE_MICROPHONE = 2;
export const SOURCE_SCREEN_SHARE = 3;

/**
 * What a host may grant this person, by role and room policy. Grants only add
 * rights: a meeting participant already speaks, so only sharing is offered;
 * a classroom student is a listener, so both are.
 */
export function grantableFor(role: string | undefined, kind: "CLASSROOM" | "MEETING", participantsCanShare?: boolean) {
  if (role === "student") return { speak: true, share: true };
  if (kind === "MEETING" && (role === "participant" || role === "guest")) return { speak: false, share: !participantsCanShare };
  return null;
}

function time(iso: string | Date | undefined) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("ar-SA", { hour: "numeric", minute: "2-digit" });
}

const ROLE_ORDER: Record<string, number> = { host: 0, cohost: 1, moderator: 2, participant: 3, student: 3, guest: 4 };

function useConfirm() {
  const [pending, setPending] = useState<{ text: string; action: () => void } | null>(null);
  const dialog = pending ? (
    <div className="room-confirm" role="alertdialog" aria-modal="true" aria-labelledby="room-confirm-text">
      <p id="room-confirm-text">{pending.text}</p>
      <div className="room-confirm__actions">
        <button type="button" className="room-btn room-btn--danger" onClick={() => { pending.action(); setPending(null); }}>تأكيد</button>
        <button type="button" className="room-btn room-btn--ghost" onClick={() => setPending(null)} autoFocus>إلغاء</button>
      </div>
    </div>
  ) : null;
  return { ask: (text: string, action: () => void) => setPending({ text, action }), dialog };
}

function ParticipantRow({
  participant,
  canModerate,
  hand,
  onMute,
  onRemove,
  onBlock,
  onLowerHand,
  grants,
  onGrant,
}: {
  participant: Participant;
  canModerate: boolean;
  hand: boolean;
  onMute: (trackSid: string) => void;
  onRemove: () => void;
  onBlock?: () => void;
  onLowerHand: () => void;
  /** Which grants the host may toggle for this person (role- and policy-dependent). */
  grants?: { speak: boolean; share: boolean };
  onGrant?: (change: { speak?: boolean; share?: boolean }) => void;
}) {
  const role = participant.attributes?.role ?? "participant";
  // Live SFU permissions: they change the moment a host grants or withdraws.
  const permissions = useParticipantPermissions({ participant });
  const sources = permissions?.canPublishSources ?? [];
  const canSpeak = sources.includes(SOURCE_MICROPHONE);
  const canShare = sources.includes(SOURCE_SCREEN_SHARE);
  const mic = participant.getTrackPublication(Track.Source.Microphone);
  const cam = participant.getTrackPublication(Track.Source.Camera);
  const screen = participant.getTrackPublication(Track.Source.ScreenShare);
  const micLive = !!mic && !mic.isMuted;
  return (
    <li className="room-person">
      <ParticipantAvatar name={participant.name || "مشارك"} src={avatarOf(participant)} colorKey={participant.identity} size={36} speaking={participant.isSpeaking} />
      <div className="room-person__main">
        <span className="room-person__name">
          {participant.name || "مشارك"}
          {participant.isLocal ? <span className="room-muted"> (أنت)</span> : null}
        </span>
        <span className="room-person__meta">
          <span className={`room-badge room-badge--${role}`}>{ROLE_LABELS[role] ?? role}</span>
          {participant.joinedAt ? <span className="room-muted">منذ {time(participant.joinedAt)}</span> : null}
        </span>
      </div>
      <span className="room-person__icons">
        {hand ? <Hand size={16} className="room-tile__hand" aria-label="رفع يده" /> : null}
        {screen ? <Monitor size={16} aria-label="يشارك الشاشة" /> : null}
        {cam && !cam.isMuted ? <Video size={16} aria-label="الكاميرا تعمل" /> : null}
        {mic ? (micLive ? <Mic size={16} aria-label="الميكروفون يعمل" /> : <MicOff size={16} aria-label="الميكروفون مكتوم" />) : null}
        <QualityBars participant={participant} />
      </span>
      {canModerate && !participant.isLocal && role !== "host" ? (
        <span className="room-person__actions">
          {/* A raised hand from someone who cannot speak: one click lets them in. */}
          {hand && grants?.speak && !canSpeak && onGrant ? (
            <button type="button" className="room-chip room-chip--ok" onClick={() => { onGrant({ speak: true }); onLowerHand(); }} aria-label={`السماح لـ${participant.name} بالتحدث`}>
              <Mic size={14} aria-hidden /> اسمح بالتحدث
            </button>
          ) : null}
          {hand ? (
            <button type="button" className="room-chip" onClick={onLowerHand} aria-label={`خفض يد ${participant.name}`}>
              <Hand size={14} aria-hidden /> خفض
            </button>
          ) : null}
          {grants?.speak && onGrant && !(hand && !canSpeak) ? (
            <button
              type="button"
              className={`room-chip ${canSpeak ? "room-chip--on" : ""}`}
              aria-pressed={canSpeak}
              onClick={() => onGrant({ speak: !canSpeak })}
              aria-label={canSpeak ? `إيقاف تحدّث ${participant.name}` : `السماح لـ${participant.name} بالتحدث`}
              title={canSpeak ? "يُطفأ ميكروفونه وكاميرته ويعود مستمعاً" : "يستطيع تشغيل الميكروفون والكاميرا"}
            >
              {canSpeak ? <MicOff size={14} aria-hidden /> : <Mic size={14} aria-hidden />} {canSpeak ? "إيقاف التحدث" : "اسمح بالتحدث"}
            </button>
          ) : null}
          {grants?.share && onGrant ? (
            <button
              type="button"
              className={`room-chip ${canShare ? "room-chip--on" : ""}`}
              aria-pressed={canShare}
              onClick={() => onGrant({ share: !canShare })}
              aria-label={canShare ? `إيقاف مشاركة ${participant.name} للشاشة` : `السماح لـ${participant.name} بمشاركة الشاشة`}
              title={canShare ? "تتوقف مشاركته فوراً إن كانت جارية" : "يظهر له زر مشاركة الشاشة"}
            >
              <MonitorUp size={14} aria-hidden /> {canShare ? "إيقاف المشاركة" : "اسمح بالمشاركة"}
            </button>
          ) : null}
          {micLive && mic?.trackSid ? (
            <button type="button" className="room-chip" onClick={() => onMute(mic.trackSid)} aria-label={`كتم ${participant.name}`} title="يستطيع المشارك إعادة تشغيل الميكروفون بنفسه">
              <MicOff size={14} aria-hidden /> كتم
            </button>
          ) : null}
          <button type="button" className="room-chip" onClick={onRemove} aria-label={`إخراج ${participant.name}`}>
            <UserMinus size={14} aria-hidden /> إخراج
          </button>
          {onBlock ? (
            <button type="button" className="room-chip room-chip--danger" onClick={onBlock} aria-label={`إيقاف وصول ${participant.name}`}>
              <ShieldBan size={14} aria-hidden /> إيقاف
            </button>
          ) : null}
        </span>
      ) : null}
    </li>
  );
}

export function ParticipantsPanel({
  api,
  status,
  hands,
  notify,
  onStatus,
  roomPath,
}: {
  api: RoomApi;
  status: RoomStatus;
  hands: Map<string, RaisedHand>;
  notify: Notify;
  onStatus: (status: RoomStatus) => void;
  roomPath: string;
}) {
  const participants = useParticipants();
  const { ask, dialog } = useConfirm();
  const sorted = useMemo(
    () =>
      [...participants].sort(
        (a, b) =>
          (ROLE_ORDER[a.attributes?.role ?? "participant"] ?? 5) - (ROLE_ORDER[b.attributes?.role ?? "participant"] ?? 5) ||
          Number(hands.has(b.identity)) - Number(hands.has(a.identity)) ||
          (a.name ?? "").localeCompare(b.name ?? "", "ar"),
      ),
    [participants, hands],
  );
  const connected = new Set(participants.map((p) => p.identity));
  const run = async (work: () => Promise<unknown>, done: string, failed: string) => {
    try {
      const result = await work();
      if (result && typeof result === "object" && "state" in result) onStatus(result as RoomStatus);
      notify(done);
    } catch (error) {
      notify(backendErrorMessage(error, failed), "warn");
    }
  };

  // Classroom blocks are by userId; meeting blocks are by seat.
  const blockFor = (identity: string) => {
    if (!status.canManage) return undefined;
    if (api.kind === "CLASSROOM") {
      const entry = status.participants?.find((p) => (p.identity ?? `etra-${p.userId}`) === identity);
      if (!entry) return undefined;
      return () =>
        ask(`إيقاف وصول ${entry.fullName}؟ سيُعاد اتصال الجميع تلقائياً بغرفة جديدة ولن يستطيع العودة حتى تسمح له.`, () =>
          void run(() => backendPost<RoomStatus>(`${roomPath}/blocks/${entry.userId}`, {}), "تم إيقاف الوصول", "تعذّر إيقاف الوصول"),
        );
    }
    const seat = status.seats?.find((s) => s.identity === identity);
    if (!seat) return undefined;
    return () =>
      ask(`إيقاف ${seat.name} في هذا الاجتماع؟ سيُعاد اتصال الجميع تلقائياً ولن يعود إلا بإذنك.`, () =>
        void run(() => backendPost<RoomStatus>(`${roomPath}/seats/${seat.id}/block`, {}), "تم الإيقاف", "تعذّر الإيقاف"),
      );
  };

  const pending = status.seats?.filter((s) => s.status === "PENDING") ?? [];
  const blockedSeats = status.seats?.filter((s) => s.status === "BLOCKED") ?? [];
  const offline =
    api.kind === "CLASSROOM"
      ? (status.participants ?? []).filter((p) => !connected.has(p.identity ?? `etra-${p.userId}`))
      : [];

  return (
    <div className="room-panel__body">
      {dialog}
      {pending.length ? (
        <section className="room-lobby" aria-label="غرفة الانتظار">
          <h3>غرفة الانتظار ({pending.length})</h3>
          <ul>
            {pending.map((seat) => (
              <li key={seat.id} className="room-person">
                <div className="room-person__main">
                  <span className="room-person__name">{seat.name}</span>
                  <span className="room-person__meta">
                    <span className="room-badge">{seat.guest ? "ضيف" : "حساب إترا"}</span>
                    {seat.email ? <span className="room-muted" dir="ltr">{seat.email}</span> : null}
                  </span>
                </div>
                <span className="room-person__actions">
                  <button type="button" className="room-chip room-chip--ok" onClick={() => void run(() => backendPost<RoomStatus>(`${roomPath}/seats/${seat.id}/decision`, { decision: "ADMIT" }), `سُمح لـ${seat.name} بالدخول`, "تعذّر القبول")}>
                    <Check size={14} aria-hidden /> قبول
                  </button>
                  <button type="button" className="room-chip room-chip--danger" onClick={() => void run(() => backendPost<RoomStatus>(`${roomPath}/seats/${seat.id}/decision`, { decision: "REJECT" }), "رُفض الطلب", "تعذّر الرفض")}>
                    <X size={14} aria-hidden /> رفض
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canShareMeeting(status, api.kind) ? <RoomInvite status={status} compact /> : null}
      <h3 className="room-panel__subtitle">في الغرفة الآن ({participants.length}{status.maxParticipants ? ` / ${status.maxParticipants}` : ""})</h3>
      <ul className="room-people">
        {sorted.map((participant) => (
          <ParticipantRow
            key={participant.identity}
            participant={participant}
            canModerate={status.canManage}
            hand={hands.has(participant.identity)}
            onLowerHand={() => void run(() => api.lowerHand(participant.identity), "خُفضت اليد", "تعذّر خفض اليد")}
            onMute={(trackSid) => void run(() => api.mute(participant.identity, trackSid), `كُتم ${participant.name}`, "تعذّر الكتم")}
            onRemove={() =>
              ask(`إخراج ${participant.name} من الغرفة الآن؟ يستطيع الدخول مجدداً ما لم توقف وصوله.`, () =>
                void run(() => api.remove(participant.identity), "أُخرج المشارك", "تعذّر الإخراج"),
              )
            }
            onBlock={blockFor(participant.identity)}
            grants={status.canManage ? grantableFor(participant.attributes?.role, api.kind, status.participantsCanShare) ?? undefined : undefined}
            onGrant={(change) =>
              void run(
                () => api.grant(participant.identity, change),
                change.share === true
                  ? `يستطيع ${participant.name} مشاركة الشاشة الآن`
                  : change.speak === true
                    ? `يستطيع ${participant.name} التحدث الآن`
                    : `أُوقفت صلاحية ${participant.name}`,
                "تعذّر تحديث الصلاحية",
              )
            }
          />
        ))}
      </ul>

      {status.canManage && (offline.length || blockedSeats.length || status.blockedUserIds?.length) ? (
        <details className="room-access">
          <summary>إدارة الوصول</summary>
          <ul>
            {offline.map((p) => {
              const blocked = status.blockedUserIds?.includes(p.userId) ?? false;
              return (
                <li key={p.userId} className="room-person">
                  <span className="room-person__name">{p.fullName}</span>
                  <span className="room-muted">{blocked ? "موقوف" : "غير متصل"}</span>
                  <button
                    type="button"
                    className={`room-chip ${blocked ? "room-chip--ok" : "room-chip--danger"}`}
                    onClick={() =>
                      blocked
                        ? void run(() => backendDelete<RoomStatus>(`${roomPath}/blocks/${p.userId}`), "سُمح بالدخول", "تعذّر تحديث الوصول")
                        : ask(`إيقاف وصول ${p.fullName}؟ لن يستطيع دخول هذا الفصل حتى تسمح له.`, () =>
                            void run(() => backendPost<RoomStatus>(`${roomPath}/blocks/${p.userId}`, {}), "تم إيقاف الوصول", "تعذّر إيقاف الوصول"),
                          )
                    }
                  >
                    {blocked ? <><ShieldCheck size={14} aria-hidden /> السماح بالدخول</> : <><ShieldBan size={14} aria-hidden /> إيقاف الوصول</>}
                  </button>
                </li>
              );
            })}
            {blockedSeats.map((seat) => (
              <li key={seat.id} className="room-person">
                <span className="room-person__name">{seat.name}</span>
                <span className="room-muted">موقوف</span>
                <button type="button" className="room-chip room-chip--ok" onClick={() => void run(() => backendDelete<RoomStatus>(`${roomPath}/seats/${seat.id}/block`), "سُمح بالدخول", "تعذّر رفع الإيقاف")}>
                  <ShieldCheck size={14} aria-hidden /> السماح بالدخول
                </button>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}

const MAX_CHAT = 500;

export function ChatPanel({
  api,
  status,
  messages,
  chatEnabled,
  notify,
  onChatEnabled,
  myIdentity,
  polls = [],
  onPoll = () => undefined,
}: {
  api: RoomApi;
  status: RoomStatus;
  messages: ChatMessage[];
  chatEnabled: boolean;
  notify: Notify;
  onChatEnabled: (enabled: boolean) => void;
  myIdentity?: string;
  polls?: RoomPoll[];
  onPoll?: (poll: RoomPoll) => void;
}) {
  const [draft, setDraft] = useState("");
  const [composing, setComposing] = useState(false);
  const openPoll = [...polls].reverse().find((p) => p.status === "OPEN");
  // The latest poll stays on top after it closes, so everyone sees the final
  // result; only older ones fold into the history.
  const currentPoll = openPoll ?? polls[polls.length - 1];
  const pastPolls = polls.filter((p) => p !== currentPoll).reverse();
  const [kind, setKind] = useState<ChatMessage["kind"]>("MESSAGE");
  const [questionsOnly, setQuestionsOnly] = useState(false);
  const [sending, setSending] = useState(false);
  const list = useRef<HTMLOListElement>(null);
  // Chat authors are keyed by room identity; photos come from whoever is connected.
  const people = useParticipants();
  const photos = useMemo(() => new Map(people.map((p) => [p.identity, avatarOf(p)])), [people]);
  const visible = messages.filter((m) => !questionsOnly || m.kind === "QUESTION");
  const announcements = messages.filter((m) => m.kind === "ANNOUNCEMENT").slice(-1);
  const canWrite = chatEnabled || status.canManage;

  useEffect(() => {
    const element = list.current;
    if (element) element.scrollTop = element.scrollHeight;
  }, [visible.length]);

  async function send() {
    const body = draft.trim();
    if (!body || sending) return;
    setSending(true);
    try {
      await api.post(body, kind);
      setDraft("");
      if (kind === "ANNOUNCEMENT") setKind("MESSAGE");
    } catch (error) {
      notify(backendErrorMessage(error, "تعذّر إرسال الرسالة"), "warn");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="room-panel__body room-chat">
      {announcements.map((m) => (
        <p key={m.id} className="room-announcement" role="note">
          <Megaphone size={16} aria-hidden /> <span>{m.body}</span>
        </p>
      ))}
      <div className="room-polls" aria-label="التصويتات">
        {status.canManage && !composing ? (
          <button type="button" className="room-chip room-polls__new" onClick={() => setComposing(true)}>
            <BarChart3 size={14} aria-hidden /> {openPoll ? "تصويت جديد (يُغلق الحالي)" : "إنشاء تصويت"}
          </button>
        ) : null}
        {composing ? <PollComposer api={api} notify={notify} onPoll={onPoll} onClose={() => setComposing(false)} /> : null}
        {currentPoll ? <PollCard poll={currentPoll} api={api} canManage={status.canManage} notify={notify} onPoll={onPoll} /> : null}
        {pastPolls.length ? (
          <details className="room-polls__past">
            <summary>تصويتات سابقة ({pastPolls.length.toLocaleString("ar-SA")})</summary>
            {pastPolls.map((poll) => (
              <PollCard key={poll.id} poll={poll} api={api} canManage={status.canManage} notify={notify} onPoll={onPoll} />
            ))}
          </details>
        ) : null}
      </div>
      <div className="room-chat__tools">
        <button type="button" className="room-chip" aria-pressed={questionsOnly} onClick={() => setQuestionsOnly((v) => !v)}>
          <CircleHelp size={14} aria-hidden /> الأسئلة فقط
        </button>
        {status.canManage ? (
          <button
            type="button"
            className="room-chip"
            aria-pressed={!chatEnabled}
            onClick={() =>
              void api
                .chatPolicy(!chatEnabled)
                .then(() => onChatEnabled(!chatEnabled))
                .catch((error) => notify(backendErrorMessage(error, "تعذّر تغيير حالة المحادثة"), "warn"))
            }
          >
            {chatEnabled ? "إغلاق المحادثة" : "فتح المحادثة"}
          </button>
        ) : null}
      </div>
      <ol className="room-messages" ref={list} aria-live="polite" aria-label="رسائل الغرفة">
        {visible.length === 0 ? <li className="room-muted room-messages__empty">لا رسائل بعد.</li> : null}
        {visible.map((m) => (
          <li key={m.id} className={`room-message room-message--${m.kind.toLowerCase()} ${m.authorKey === myIdentity ? "room-message--mine" : ""}`}>
            <div className="room-message__head">
              <ParticipantAvatar name={m.authorName} src={photos.get(m.authorKey)} colorKey={m.authorKey} size={24} />
              <strong>{m.authorName}</strong>
              {m.authorRole !== "participant" && m.authorRole !== "student" ? <span className="room-badge">{ROLE_LABELS[m.authorRole] ?? m.authorRole}</span> : null}
              {m.kind === "QUESTION" ? <span className={`room-badge ${m.answeredAt ? "room-badge--ok" : "room-badge--q"}`}>{m.answeredAt ? "تمت الإجابة" : "سؤال"}</span> : null}
              <time dateTime={m.createdAt} className="room-muted">{time(m.createdAt)}</time>
            </div>
            {/* Rendered as text: React escapes it; no HTML/markdown from users. */}
            <p className="room-message__body">{m.body}</p>
            {status.canManage ? (
              <div className="room-message__actions">
                {m.kind === "QUESTION" ? (
                  <button type="button" className="room-chip" onClick={() => void api.answered(m.id).catch((e) => notify(backendErrorMessage(e, "تعذّر التحديث"), "warn"))}>
                    <Check size={14} aria-hidden /> {m.answeredAt ? "إلغاء الإجابة" : "تمت الإجابة"}
                  </button>
                ) : null}
                <button type="button" className="room-chip room-chip--danger" aria-label="حذف الرسالة" onClick={() => void api.deleteMessage(m.id).catch((e) => notify(backendErrorMessage(e, "تعذّر الحذف"), "warn"))}>
                  <Trash2 size={14} aria-hidden />
                </button>
              </div>
            ) : null}
          </li>
        ))}
      </ol>
      {canWrite ? (
        <form
          className="room-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void send();
          }}
        >
          <div className="room-composer__kinds" role="radiogroup" aria-label="نوع الرسالة">
            {(["MESSAGE", "QUESTION", ...(status.canManage ? (["ANNOUNCEMENT"] as const) : [])] as const).map((value) => (
              <button key={value} type="button" role="radio" aria-checked={kind === value} className="room-chip" onClick={() => setKind(value)}>
                {value === "MESSAGE" ? "رسالة" : value === "QUESTION" ? "سؤال" : "إعلان"}
              </button>
            ))}
          </div>
          <div className="room-composer__row">
            <textarea
              value={draft}
              maxLength={MAX_CHAT}
              rows={2}
              placeholder={kind === "QUESTION" ? "اكتب سؤالك للمرشد…" : kind === "ANNOUNCEMENT" ? "إعلان يظهر للجميع أعلى المحادثة…" : "اكتب رسالة…"}
              aria-label="نص الرسالة"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button type="submit" className="room-btn room-btn--primary room-btn--round" disabled={!draft.trim() || sending} aria-label="إرسال">
              <Send size={18} aria-hidden />
            </button>
          </div>
          <span className="room-hint">{draft.length}/{MAX_CHAT}</span>
        </form>
      ) : (
        <p className="room-callout" role="status">أغلق المضيف المحادثة حالياً.</p>
      )}
    </div>
  );
}
