import { createZodDto } from 'nestjs-zod';
import {
  createCouponSchema,
  listCouponsQuerySchema,
  previewCouponSchema,
  previewDraftCouponSchema,
  updateCouponSchema,
} from '@etra/validators';

export class CreateCouponDto extends createZodDto(createCouponSchema) {}
export class UpdateCouponDto extends createZodDto(updateCouponSchema) {}
export class PreviewCouponDto extends createZodDto(previewCouponSchema) {}
export class PreviewDraftCouponDto extends createZodDto(
  previewDraftCouponSchema,
) {}
export class ListCouponsQueryDto extends createZodDto(listCouponsQuerySchema) {}
