import { z } from "zod";

export const liveLabInput = z
  .object({
    title: z.string().trim().min(3).max(120),
    description: z.string().trim().min(5).max(2000),
    courseId: z.string().uuid().optional(),
    trackId: z.string().uuid().optional(),
    mentorIds: z.array(z.string().uuid()).max(10),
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
      /^(show (version|ip interface brief|interfaces( status| Ethernet0\/[0-3])?|vlan brief|mac address-table( dynamic)?|running-config|startup-config|spanning-tree( vlan \d+)?)|ping (10\.250\.10\.[12])( repeat [1-5])?|enable|configure terminal|interface Ethernet0\/[12]|switchport mode access|switchport access vlan (10|20)|vlan (10|20)|name [a-zA-Z0-9_-]{1,32}|no shutdown|shutdown|end|exit|write memory)$/i.test(
        v,
      ),
    "هذا الأمر خارج نطاق تمرين VLAN التجريبي",
  );
