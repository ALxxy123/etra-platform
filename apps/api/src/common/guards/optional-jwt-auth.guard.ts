import { ExecutionContext, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/**
 * حارس «الزائر أو المشتري» — يصادق حين يوجد رمز، ويمرّر حين لا يوجد.
 *
 * صفحة المعسكر عامة ليفهرسها قوقل ويتصفّحها الزائر، وفي الوقت نفسه تُظهر
 * رابط الدخول لمن اشترى. و`@Public()` وحده لا يحقّق الشقّين: `JwtAuthGuard`
 * يعيد `true` مبكراً للمسارات العامة فلا يعمل passport أصلاً، فيبقى
 * `request.user` فارغاً حتى لمن أرسل رمزاً صالحاً — و`@CurrentUser()` تعيد
 * `undefined` دائماً. النتيجة كانت أنّ المشتري لا يرى رابط ديسكورد أبداً في
 * صفحة معسكره.
 *
 * هذا الحارس يشغّل passport فعلاً ثم يبتلع الفشل: رمز فاسد أو منتهٍ أو غائب
 * يعني زائراً، لا رفضاً — لأن المسار عام بطبيعته.
 */
@Injectable()
export class OptionalJwtAuthGuard extends AuthGuard('jwt') {
  override async canActivate(context: ExecutionContext): Promise<boolean> {
    try {
      await super.canActivate(context);
    } catch {
      // زائر — المسار عام، والغياب ليس خطأً
    }
    return true;
  }

  /**
   * `super.canActivate` ينادي `handleRequest` قبل أن يرمي، وسلوكه الافتراضي
   * أن يرمي `UnauthorizedException`. نُعيده هنا ليُرجع `null` بدل الرمي، فلا
   * يعتمد المسار على التقاط الاستثناء في كل نداء.
   */
  override handleRequest<TUser>(_err: unknown, user: TUser): TUser {
    return (user || null) as TUser;
  }
}
