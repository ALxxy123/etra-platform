import { Injectable, PipeTransform } from '@nestjs/common';

/** يزيل الفراغات الزائدة من النصوص قبل المعالجة */
@Injectable()
export class TrimPipe implements PipeTransform {
  transform(value: unknown): unknown {
    if (typeof value === 'string') return value.trim();
    if (value && typeof value === 'object') {
      for (const key of Object.keys(value as Record<string, unknown>)) {
        const v = (value as Record<string, unknown>)[key];
        if (typeof v === 'string') {
          (value as Record<string, unknown>)[key] = v.trim();
        }
      }
    }
    return value;
  }
}
