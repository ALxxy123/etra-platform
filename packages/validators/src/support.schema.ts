import { z } from "zod";
import {
  SUPPORT_CATEGORY,
  SUPPORT_PRIORITY,
  SUPPORT_STATUS,
} from "@etra/constants";

/** نص رسالة الدعم — حدّ أعلى يمنع إغراق القاعدة برسالة واحدة ضخمة. */
const messageBody = z.string().trim().min(2).max(5000);

export const createTicketSchema = z.object({
  subject: z.string().trim().min(3).max(200),
  category: z
    .enum([
      SUPPORT_CATEGORY.TECHNICAL,
      SUPPORT_CATEGORY.BILLING,
      SUPPORT_CATEGORY.CONTENT,
      SUPPORT_CATEGORY.OTHER,
    ])
    .default(SUPPORT_CATEGORY.TECHNICAL),
  priority: z
    .enum([
      SUPPORT_PRIORITY.LOW,
      SUPPORT_PRIORITY.MEDIUM,
      SUPPORT_PRIORITY.HIGH,
    ])
    .default(SUPPORT_PRIORITY.MEDIUM),
  body: messageBody,
});
export type CreateTicketInput = z.infer<typeof createTicketSchema>;

export const replyTicketSchema = z.object({ body: messageBody });
export type ReplyTicketInput = z.infer<typeof replyTicketSchema>;

export const updateTicketSchema = z
  .object({
    status: z.enum([
      SUPPORT_STATUS.OPEN,
      SUPPORT_STATUS.PENDING,
      SUPPORT_STATUS.RESOLVED,
      SUPPORT_STATUS.CLOSED,
    ]),
    priority: z.enum([
      SUPPORT_PRIORITY.LOW,
      SUPPORT_PRIORITY.MEDIUM,
      SUPPORT_PRIORITY.HIGH,
    ]),
    assignedToId: z.string().uuid().nullable(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, {
    message: "لا يوجد تغيير مطلوب",
  });
export type UpdateTicketInput = z.infer<typeof updateTicketSchema>;

export const listTicketsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(100).default(20),
  search: z.string().trim().max(100).optional(),
  category: createTicketSchema.shape.category.removeDefault().optional(),
  priority: createTicketSchema.shape.priority.removeDefault().optional(),
  status: z
    .enum([
      SUPPORT_STATUS.OPEN,
      SUPPORT_STATUS.PENDING,
      SUPPORT_STATUS.RESOLVED,
      SUPPORT_STATUS.CLOSED,
    ])
    .optional(),
});
export type ListTicketsQuery = z.infer<typeof listTicketsQuerySchema>;

export const supportRequesterSectionSchema = z.enum([
  "enrollments",
  "payments",
  "invoices",
  "subscriptions",
  "assignments",
  "quizzes",
  "certificates",
  "lessons",
  "tickets",
  "courses",
  "wallet",
]);
export type SupportRequesterSection = z.infer<
  typeof supportRequesterSectionSchema
>;
export const supportRequesterPageSchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  pageSize: z.coerce.number().int().positive().max(50).default(10),
});
export type SupportRequesterPage = z.infer<typeof supportRequesterPageSchema>;
