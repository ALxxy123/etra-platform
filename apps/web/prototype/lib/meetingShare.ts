import { backendGet, backendPost } from "./backendClient";

/** Server response for a meeting's permanent share link (admin only). */
export type MeetingShareLink = {
  inviteId: string;
  /** `/meet/join/<secret>` — the secret is recomputed by the server, never stored. */
  path: string;
  allowGuests: boolean;
  /** Whether guests are enabled platform-wide (an operator setting). */
  guestsAvailable: boolean;
  lobbyEnabled: boolean;
  expiresAt: string;
  useCount: number;
};

/** Never render a half-formed link: an unexpected body is an error, not "undefined". */
function checked(link: MeetingShareLink) {
  if (!link || typeof link.path !== "string" || !/^\/meet\/join\/[A-Za-z0-9_-]{43}$/.test(link.path))
    throw new Error("تعذّر تجهيز رابط الاجتماع");
  return link;
}

export function fetchShareLink(meetingId: string) {
  return backendGet<MeetingShareLink>(`/live-meetings/${meetingId}/share-link`).then(checked);
}

export function resetShareLink(meetingId: string) {
  return backendPost<MeetingShareLink>(`/live-meetings/${meetingId}/share-link/reset`, {}).then(checked);
}

export function absoluteLink(path: string) {
  return `${window.location.origin}${path}`;
}

/** Ready-to-paste invitation, like "copy joining info" in other meeting apps. */
export function invitationText(input: { title: string; url: string; startAt?: string | null; state?: string }) {
  const when =
    input.startAt && input.state !== "RUNNING"
      ? new Date(input.startAt).toLocaleString("ar-SA", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit" })
      : null;
  return [
    `دعوة إلى اجتماع على إترا: ${input.title}`,
    when ? `الموعد: ${when} (بتوقيت جهازك)` : "الاجتماع جارٍ الآن",
    `رابط الانضمام: ${input.url}`,
  ].join("\n");
}

export function whatsappHref(text: string) {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

export function mailHref(subject: string, body: string) {
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

export async function copyToClipboard(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
