import { createZodDto } from 'nestjs-zod';
import {
  createCoursePaymentSchema,
  createSubscriptionSchema,
} from '@etra/validators';

export class CreateCoursePaymentDto extends createZodDto(
  createCoursePaymentSchema,
) {}
export class CreateSubscriptionDto extends createZodDto(
  createSubscriptionSchema,
) {}
