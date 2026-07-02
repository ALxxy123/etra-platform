import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import { map, Observable } from 'rxjs';

interface Wrapped<T> {
  success: true;
  data: T;
}

/** يلفّ كل استجابة ناجحة في غلاف موحّد { success, data } */
@Injectable()
export class TransformInterceptor<T>
  implements NestInterceptor<T, Wrapped<T>>
{
  intercept(
    _context: ExecutionContext,
    next: CallHandler<T>,
  ): Observable<Wrapped<T>> {
    return next.handle().pipe(map((data) => ({ success: true as const, data })));
  }
}
