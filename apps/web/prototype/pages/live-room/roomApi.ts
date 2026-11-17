import {
  API_URL,
  BackendError,
  backendDelete,
  backendGet,
  backendPost,
} from "../../lib/backendClient";
import type {
  ChatMessage,
  ChatState,
  RoomCredentials,
  RoomGrant,
  RoomPoll,
  RoomStatus,
} from "../../lib/liveClassroom";

export type TelemetrySample = {
  quality: "excellent" | "good" | "poor" | "lost" | "unknown";
  packetLossPct?: number;
  jitterMs?: number;
  rttMs?: number;
  reconnects: number;
};

/** A browser's own account of its media-server connection (diagnostics for admins). */
export type ConnectionEvent = {
  event: "reconnecting" | "reconnected" | "disconnected" | "rejoined";
  /** livekit-client DisconnectReason name. */
  reason?: string;
  downMs?: number;
  online?: boolean;
};

/** The one surface the room UI talks to; classroom, meeting and guest share it. */
export type RoomApi = {
  kind: "CLASSROOM" | "MEETING";
  guest: boolean;
  status(): Promise<RoomStatus>;
  token(): Promise<RoomCredentials>;
  start(): Promise<RoomStatus>;
  startWithRecording?(): Promise<RoomStatus>;
  recordingPart?(id: string): Promise<{ url: string }>;
  end(): Promise<RoomStatus>;
  chat(): Promise<ChatState>;
  post(body: string, kind: ChatMessage["kind"]): Promise<ChatMessage>;
  deleteMessage(id: string): Promise<unknown>;
  answered(id: string): Promise<ChatMessage>;
  hand(raised: boolean): Promise<unknown>;
  lowerHand(identity: string): Promise<unknown>;
  chatPolicy(enabled: boolean): Promise<unknown>;
  remove(identity: string): Promise<unknown>;
  mute(identity: string, trackSid: string): Promise<unknown>;
  telemetry(sample: TelemetrySample): Promise<unknown>;
  connection(event: ConnectionEvent): Promise<unknown>;
  polls(): Promise<RoomPoll[]>;
  createPoll(question: string, options: string[]): Promise<RoomPoll>;
  vote(pollId: string, option: number): Promise<RoomPoll>;
  closePoll(pollId: string): Promise<RoomPoll>;
  grant(identity: string, change: Partial<RoomGrant>): Promise<RoomGrant & { identity: string }>;
};

function authed(base: string): Omit<RoomApi, "kind" | "guest" | "start" | "end"> & Pick<RoomApi, "start" | "end"> {
  return {
    status: () => backendGet<RoomStatus>(base),
    token: () => backendPost<RoomCredentials>(`${base}/token`, {}),
    start: () => backendPost<RoomStatus>(`${base}/start`, {}),
    end: () => backendPost<RoomStatus>(`${base}/end`, {}),
    chat: () => backendGet<ChatState>(`${base}/chat`),
    post: (body, kind) => backendPost<ChatMessage>(`${base}/chat`, { body, kind }),
    deleteMessage: (id) => backendDelete(`${base}/chat/${id}`),
    answered: (id) => backendPost<ChatMessage>(`${base}/chat/${id}/answered`, {}),
    hand: (raised) => backendPost(`${base}/hand`, { raised }),
    lowerHand: (identity) => backendDelete(`${base}/hand/${encodeURIComponent(identity)}`),
    chatPolicy: (enabled) => backendPost(`${base}/chat-policy`, { enabled }),
    remove: (identity) => backendPost(`${base}/participants/remove`, { identity }),
    mute: (identity, trackSid) => backendPost(`${base}/participants/mute`, { identity, trackSid }),
    telemetry: (sample) => backendPost(`${base}/telemetry`, sample),
    connection: (event) => backendPost(`${base}/connection`, event),
    polls: () => backendGet<RoomPoll[]>(`${base}/polls`),
    createPoll: (question, options) => backendPost<RoomPoll>(`${base}/polls`, { question, options }),
    vote: (pollId, option) => backendPost<RoomPoll>(`${base}/polls/${pollId}/vote`, { option }),
    closePoll: (pollId) => backendPost<RoomPoll>(`${base}/polls/${pollId}/close`, {}),
    grant: (identity, change) => backendPost<RoomGrant & { identity: string }>(`${base}/participants/permissions`, { identity, ...change }),
  };
}

export function classroomApi(sessionId: string): RoomApi {
  const base = `/live-classroom/${sessionId}`;
  return {
    kind: "CLASSROOM", guest: false, ...authed(base),
    startWithRecording: () => backendPost<RoomStatus>(`${base}/start-with-recording`, {}),
    recordingPart: (id) => backendGet<{ url: string }>(`${base}/recordings/${encodeURIComponent(id)}`),
  };
}

export function meetingApi(meetingId: string): RoomApi {
  return { kind: "MEETING", guest: false, ...authed(`/live-meetings/${meetingId}`) };
}

export const GUEST_HEADER = "x-etra-meeting-guest";
const guestStorageKey = (meetingId: string) => `etra-meeting-guest:${meetingId}`;

/** Guest keys live in sessionStorage only: they die with the tab. */
export function storeGuestKey(meetingId: string, key: string) {
  try {
    sessionStorage.setItem(guestStorageKey(meetingId), key);
  } catch {
    /* private mode: the guest simply has to keep this tab open */
  }
}
export function readGuestKey(meetingId: string): string | null {
  try {
    return sessionStorage.getItem(guestStorageKey(meetingId));
  } catch {
    return null;
  }
}

async function guestCall<T>(path: string, key: string, method: "GET" | "POST", body?: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method,
    credentials: "omit",
    headers: { [GUEST_HEADER]: key, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok) {
    let message = "";
    try {
      const payload = (await res.json()) as { error?: string | { message?: string | string[] } };
      const error = payload.error;
      message = typeof error === "string" ? error : Array.isArray(error?.message) ? error.message.join("، ") : (error?.message ?? "");
    } catch {
      /* non-JSON proxy error */
    }
    throw new BackendError(message || "تعذّر إتمام الطلب — حاول مجدداً", res.status);
  }
  return ((await res.json()) as { data: T }).data;
}

export function guestMeetingApi(meetingId: string, key: string): RoomApi {
  const base = `/live-meetings/guest/${meetingId}`;
  const denied = () => Promise.reject(new BackendError("غير متاح للضيوف", 403));
  return {
    kind: "MEETING",
    guest: true,
    status: () => guestCall<RoomStatus>(base, key, "GET"),
    token: () => guestCall<RoomCredentials>(`${base}/token`, key, "POST", {}),
    start: denied,
    end: denied,
    chat: () => guestCall<ChatState>(`${base}/chat`, key, "GET"),
    post: (body, kind) => guestCall<ChatMessage>(`${base}/chat`, key, "POST", { body, kind }),
    deleteMessage: denied,
    answered: denied,
    hand: (raised) => guestCall(`${base}/hand`, key, "POST", { raised }),
    lowerHand: denied,
    chatPolicy: denied,
    remove: denied,
    mute: denied,
    telemetry: (sample) => guestCall(`${base}/telemetry`, key, "POST", sample),
    connection: (event) => guestCall(`${base}/connection`, key, "POST", event),
    polls: () => guestCall<RoomPoll[]>(`${base}/polls`, key, "GET"),
    createPoll: denied,
    vote: (pollId, option) => guestCall<RoomPoll>(`${base}/polls/${pollId}/vote`, key, "POST", { option }),
    closePoll: denied,
    grant: denied,
  };
}

export type InvitePreview = {
  title: string;
  state: "WAITING" | "RUNNING" | "ENDED" | "CANCELLED";
  startAt: string;
  /** A person without an ETRA account may ask to join with their name. */
  guestsAllowed: boolean;
  lobby: boolean;
};

/** Public: what a link holder may see before choosing how to join. Consumes nothing. */
export async function invitePreview(invite: string) {
  const res = await fetch(`${API_URL}/live-meetings/guest/preview`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite }),
  });
  if (!res.ok) {
    let message = "";
    try {
      const payload = (await res.json()) as { error?: string | { message?: string | string[] } };
      const error = payload.error;
      message = typeof error === "string" ? error : Array.isArray(error?.message) ? error.message.join("، ") : (error?.message ?? "");
    } catch {
      /* ignore */
    }
    throw new BackendError(message || "تعذّر قراءة رابط الدعوة", res.status);
  }
  return ((await res.json()) as { data: InvitePreview }).data;
}

export async function guestJoin(invite: string, displayName: string) {
  const res = await fetch(`${API_URL}/live-meetings/guest/join`, {
    method: "POST",
    credentials: "omit",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ invite, displayName }),
  });
  if (!res.ok) {
    let message = "";
    try {
      const payload = (await res.json()) as { error?: string | { message?: string | string[] } };
      const error = payload.error;
      message = typeof error === "string" ? error : Array.isArray(error?.message) ? error.message.join("، ") : (error?.message ?? "");
    } catch {
      /* ignore */
    }
    throw new BackendError(message || "تعذّر الانضمام", res.status);
  }
  return ((await res.json()) as { data: { meetingId: string; guestKey: string; status: string } }).data;
}
