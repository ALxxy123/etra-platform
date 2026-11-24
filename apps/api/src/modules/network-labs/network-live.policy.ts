import { z } from "zod";

const TEMPLATE_ID = /^[a-z][a-z0-9-]{1,47}$/;
const TEMPLATE_VERSION = /^\d{1,3}\.\d{1,3}\.\d{1,3}$/;

export const liveLabInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(2000),
    courseId: z.string().uuid().optional(),
    trackId: z.string().uuid().optional(),
    mentorIds: z.array(z.string().uuid()).max(10),
    templateId: z.string().regex(TEMPLATE_ID),
    templateVersion: z.string().regex(TEMPLATE_VERSION),
  })
  .strict()
  .refine(
    (v) => !!v.courseId !== !!v.trackId,
    "اختر معسكرًا أو مسار إرشاد واحدًا",
  );

export const liveLabUpdate = z
  .object({
    revision: z.number().int().min(0),
    published: z.boolean(),
    mentorIds: z.array(z.string().uuid()).max(10).optional(),
    title: z.string().trim().min(3).max(120).optional(),
    description: z.string().trim().min(5).max(2000).optional(),
    templateId: z.string().regex(TEMPLATE_ID).optional(),
    templateVersion: z.string().regex(TEMPLATE_VERSION).optional(),
  })
  .strict()
  .refine(
    (v) => !v.templateId === !v.templateVersion,
    "اختر التمرين وإصداره معًا",
  );
export type LiveLabUpdate = z.infer<typeof liveLabUpdate>;

/**
 * IOS runs any unambiguous abbreviation ("relo" is reload), so every token of
 * three or more characters is compared as a prefix of these keywords. The list
 * mirrors RISKY_KEYWORDS in scripts/network-live/catalog.py; the lab worker's
 * per-exercise allowlist remains the final authority.
 */
export const RISKY_KEYWORDS = [
  "aaa", "alias", "archive", "bash", "boot", "config-register", "connect", "copy", "crypto",
  "debug", "delete", "erase", "event", "format", "fsck", "ftp", "guestshell", "http",
  "kron", "license", "line", "macro", "mkdir", "more", "password", "privilege", "reload",
  "rename", "rlogin", "rmdir", "scp", "secret", "service", "shell", "snmp-server", "squeeze",
  "ssh", "tclsh", "telnet", "tftp", "transport", "username", "vty",
] as const;
/** Any spelling of the management port: e0/0, Et 0/0, ethernet0/0 ... */
const MANAGEMENT_PORT = /(?<![a-z0-9])e[a-z]*\s*0\/0(?![0-9])/i;
const PRIVATE_TARGET = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

export function commandRisky(command: string): boolean {
  const [verb, subject] = command.toLowerCase().trim().split(/\s+/);
  if (verb && subject && "show".startsWith(verb) &&
      ["version", "hardware", "tech-support"].some((word) => word.startsWith(subject))) return true;
  if (MANAGEMENT_PORT.test(command)) return true;
  return command
    .toLowerCase()
    .split(/\s+/)
    .some(
      (token) =>
        token.length >= 3 && RISKY_KEYWORDS.some((keyword) => keyword.startsWith(token)),
    );
}

export function learnerOutput(output: string): string {
  return output
    .replace(/^.*(?:username|secret|password).*$/gim, "[credentials hidden]")
    .replace(/^.*(?:\bversion\s+\d|Cisco IOS|IOS-XE|System image file|ROM:|BOOTLDR:).*$/gim,
      "[system information hidden]");
}

function reachesOutside(command: string): boolean {
  const [verb, target] = command.toLowerCase().split(/\s+/);
  const probe = !!verb && verb.length >= 2 && ("ping".startsWith(verb) || "traceroute".startsWith(verb));
  return probe && !PRIVATE_TARGET.test(target ?? "");
}

// Deliberately limited lab grammar. Terminal input never reaches a host shell.
export const pilotCommand = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine(
    (v) => /^[a-zA-Z0-9 ,./_-]+$/.test(v) && !commandRisky(v) && !reachesOutside(v),
    "هذا الأمر خارج نطاق هذا التمرين",
  );

export const liveTemplateSchema = z
  .object({
    id: z.string().regex(TEMPLATE_ID),
    version: z.string().regex(TEMPLATE_VERSION),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    title: z.string().min(3).max(120),
    description: z.string().min(5).max(2000),
    objectives: z.array(z.string().max(400)).max(12),
    hints: z.array(z.string().max(180)).max(12).optional(),
    nodes: z
      .array(
        z
          .object({
            id: z.string().regex(/^[a-z][a-z0-9_]{0,15}$/),
            role: z.enum(["L2", "L3"]),
          })
          .strict(),
      )
      .min(1)
      .max(8),
    links: z.array(z.tuple([z.string().max(60), z.string().max(60)])).max(24),
  })
  .strict();
export type LiveTemplate = z.infer<typeof liveTemplateSchema>;

export const ATTEMPT_STATES = ["starting", "running", "error", "stopped", "expired"] as const;
export type AttemptState = (typeof ATTEMPT_STATES)[number];
