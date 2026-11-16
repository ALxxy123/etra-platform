import { useEffect, useState } from "react";
import { backendGet } from "./backendClient";
import { readBackendUser } from "./cartStorage";

export type RoomState = "WAITING" | "RUNNING" | "ENDED" | "CANCELLED";
export type RoomRole = "host" | "cohost" | "moderator" | "student" | "participant" | "guest";

/** Common status for bootcamp classrooms and independent meetings. */
export type RoomStatus = {
  kind: "CLASSROOM" | "MEETING";
  /** How you will appear in the room: your current platform name and photo. */
  me?: { name: string; avatarUrl: string | null };
  /** What the host granted you beyond your role (speak / share screen). */
  myGrant?: RoomGrant;
  id?: string;
  title: string;
  description?: string | null;
  courseId?: string | null;
  bootcampTitle?: string | null;
  hostName?: string | null;
  startAt?: string;
  endAt?: string | null;
  state: RoomState;
  endReason?: string | null;
  roomName: string | null;
  recording?: { available: boolean; enabled: boolean; pending: boolean; failed: boolean; parts: string[] };
  canManage: boolean;
  canPublish: boolean;
  myRole?: RoomRole;
  myIdentity?: string;
  myStatus?: "INVITED" | "PENDING" | "ADMITTED" | "REJECTED" | "BLOCKED";
  chatEnabled?: boolean;
  maxParticipants?: number;
  allowGuests?: boolean;
  lobbyEnabled?: boolean;
  participantsCanShare?: boolean;
  /** Classroom managers only. */
  blockedUserIds?: string[];
  participants?: { userId: string; identity?: string; fullName: string }[];
  /** Meeting managers only. */
  seats?: MeetingSeat[];
  invites?: MeetingInvite[];
};

/** @deprecated kept for older imports; use RoomStatus. */
export type ClassroomStatus = RoomStatus;

export type MeetingSeat = {
  id: string;
  identity: string;
  userId: string | null;
  name: string;
  email: string | null;
  role: "HOST" | "COHOST" | "PARTICIPANT" | "GUEST" | "MODERATOR";
  status: "INVITED" | "PENDING" | "ADMITTED" | "REJECTED" | "BLOCKED";
  guest: boolean;
  createdAt: string;
};

export type MeetingInvite = {
  id: string;
  label: string | null;
  allowGuests: boolean;
  expiresAt: string;
  revokedAt: string | null;
  maxUses: number | null;
  useCount: number;
  createdAt: string;
  active: boolean;
  /** The meeting's permanent share link (shown in its own card, not the list). */
  share?: boolean;
};

export type RoomCredentials = {
  token: string;
  serverUrl: string;
  roomName: string;
  expiresIn: number;
  canPublish: boolean;
  role?: RoomRole;
};
export type ClassroomCredentials = RoomCredentials;

export type ChatMessage = {
  id: string;
  authorKey: string;
  authorName: string;
  authorRole: string;
  kind: "MESSAGE" | "QUESTION" | "ANNOUNCEMENT";
  body: string;
  answeredAt: string | null;
  createdAt: string;
};

export type RaisedHand = { identity: string; name: string; raisedAt: string };

export type RoomGrant = { speak: boolean; share: boolean };

/** A host-run poll. Only aggregate counts exist on the client — never who voted for what. */
export type RoomPoll = {
  id: string;
  question: string;
  options: string[];
  status: "OPEN" | "CLOSED";
  createdByName: string;
  createdAt: string;
  closedAt: string | null;
  counts: number[];
  total: number;
  /** Present on responses for the current viewer; absent on room broadcasts. */
  myVote?: number | null;
};
export type ChatState = { chatEnabled: boolean; messages: ChatMessage[]; hands: RaisedHand[] };

export type Availability = { enabled: boolean; meetings: boolean; admin: boolean };

// One discovery request per signed-in user for all session buttons on a page.
const availability = new Map<string, { expires: number; promise: Promise<Availability> }>();
const OFF: Availability = { enabled: false, meetings: false, admin: false };

export function useLiveAvailability(): Availability {
  const userId = readBackendUser()?.id;
  const [value, setValue] = useState<Availability>(OFF);
  useEffect(() => {
    let active = true;
    setValue(OFF);
    if (!userId) return;
    let entry = availability.get(userId);
    if (!entry || entry.expires < Date.now()) {
      entry = {
        expires: Date.now() + 30_000,
        promise: backendGet<Partial<Availability>>("/live-classroom/availability")
          .then((data) => ({
            enabled: data.enabled === true,
            meetings: data.meetings === true,
            admin: data.admin === true,
          }))
          .catch(() => OFF),
      };
      availability.set(userId, entry);
    }
    void entry.promise.then((next) => {
      if (active) setValue(next);
    });
    return () => {
      active = false;
    };
  }, [userId]);
  return value;
}

export function useLiveClassroomAvailable() {
  return useLiveAvailability().enabled;
}

export function classroomConnectionLabel(state: string) {
  switch (state) {
    case "connected":
      return "متصل";
    case "connecting":
      return "جارٍ الاتصال…";
    case "reconnecting":
    case "signalReconnecting":
      return "انقطع الاتصال مؤقتاً — جارٍ إعادة الاتصال…";
    default:
      return "غير متصل";
  }
}

export const ROLE_LABELS: Record<string, string> = {
  host: "المضيف",
  cohost: "مضيف مشارك",
  moderator: "إدارة إترا",
  student: "طالب",
  participant: "مشارك",
  guest: "ضيف",
};
