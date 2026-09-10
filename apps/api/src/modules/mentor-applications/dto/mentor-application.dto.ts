import { z } from "zod";
import { MENTOR_FILTER_DOMAINS } from "@etra/validators";
import { createZodDto } from "nestjs-zod";
import {
  createMentorApplicationSchema,
  reviewMentorApplicationSchema,
} from "@etra/validators";

export class CreateMentorApplicationDto extends createZodDto(
  createMentorApplicationSchema,
) {}
export class ReviewMentorApplicationDto extends createZodDto(
  reviewMentorApplicationSchema,
) {}

export const mentorSearchSchema = z.object({
  page: z.coerce.number().int().min(1).max(100000).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(120).default(""),
  status: z.enum(["PENDING", "APPROVED", "REJECTED"]).optional(),
  domain: z.enum(MENTOR_FILTER_DOMAINS).optional(),
  minExperience: z.coerce.number().int().min(0).max(60).default(0),
  shortlisted: z.enum(["true", "false"]).optional(),
  sort: z.enum(["newest", "oldest", "experience", "rating"]).default("newest"),
});
export class MentorSearchDto extends createZodDto(mentorSearchSchema) {}
export const mentorTriageSchema = z.object({
  shortlisted: z.boolean(),
  rating: z.number().int().min(0).max(5),
  internalNote: z.string().trim().max(2000),
});
export class MentorTriageDto extends createZodDto(mentorTriageSchema) {}
