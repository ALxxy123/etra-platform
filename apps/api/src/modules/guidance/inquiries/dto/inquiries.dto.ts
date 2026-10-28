import { createZodDto } from 'nestjs-zod';
import { askGuidanceInquirySchema, guidanceInquiryMessageSchema } from '@etra/validators';

export class AskGuidanceInquiryDto extends createZodDto(askGuidanceInquirySchema) {}
export class GuidanceInquiryMessageDto extends createZodDto(guidanceInquiryMessageSchema) {}
