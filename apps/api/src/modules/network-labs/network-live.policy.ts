import { z } from "zod";

export const liveLabInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(2000),
    courseId: z.string().uuid().optional(),
    trackId: z.string().uuid().optional(),
    mentorIds: z.array(z.string().uuid()).max(10),
    templateId: z
      .string()
      .regex(/^[a-z][a-z0-9-]{1,47}$/)
      .default("vlan-connectivity"),
    templateVersion: z
      .string()
      .regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/)
      .default("1.0.0"),
  })
  .strict()
  .refine(
    (v) => !!v.courseId !== !!v.trackId,
    "اختر معسكرًا أو مسار إرشاد واحدًا",
  );

// Deliberately limited pilot grammar. Never pass terminal input to a host shell.
export const pilotCommand = z
  .string()
  .trim()
  .min(1)
  .max(180)
  .refine(
    (v) =>
      /^[a-zA-Z0-9 ./_-]+$/.test(v) &&
      (!/^ping /i.test(v) ||
        /^ping (10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v)) &&
      !/Ethernet0\/0|\b(tclsh|shell|guestshell|bash|reload|copy|delete|erase|username|aaa)\b/i.test(
        v,
      ),
    "هذا الأمر خارج نطاق تمرين VLAN التجريبي",
  );

export const liveTemplateSchema = z
  .object({
    id: z.string().regex(/^[a-z][a-z0-9-]{1,47}$/),
    version: z.string().regex(/^\d{1,3}\.\d{1,3}\.\d{1,3}$/),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    title: z.string().min(3).max(120),
    description: z.string().min(5).max(2000),
    objectives: z.array(z.string().max(400)).max(12),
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
