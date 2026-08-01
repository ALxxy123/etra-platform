import { randomBytes } from 'node:crypto';
import {
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** ما نحتاجه فعلاً من حساب قوقل — لا نطلب أي نطاق حسّاس. */
export interface GoogleProfile {
  googleId: string;
  email: string;
  emailVerified: boolean;
  fullName: string;
  avatarUrl?: string;
}

const AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
const SCOPES = 'openid email profile';

/**
 * تدفّق OAuth من طرف الخادم: المتصفح يذهب إلى قوقل ويعود بـ`code`، ونحن
 * نبادله بالرمز **خادماً لخادم**. لا سكربت من قوقل في الواجهة (فلا تعديل على
 * CSP)، ولا رمز حسّاس يمرّ عبر عنوان الصفحة.
 */
@Injectable()
export class GoogleService {
  private readonly logger = new Logger(GoogleService.name);

  constructor(private readonly config: ConfigService) {}

  get isConfigured(): boolean {
    return Boolean(this.clientId && this.clientSecret);
  }

  private get clientId(): string | undefined {
    return this.config.get<string>('GOOGLE_CLIENT_ID')?.trim() || undefined;
  }

  private get clientSecret(): string | undefined {
    return this.config.get<string>('GOOGLE_CLIENT_SECRET')?.trim() || undefined;
  }

  /**
   * عنوان العودة يجب أن يطابق ما في لوحة قوقل حرفاً بحرف. نشتقّه من
   * `API_PUBLIC_URL` فلا يحتاج متغيّراً ثالثاً إلا عند الحاجة لتجاوزه.
   */
  callbackUrl(): string {
    const explicit = this.config.get<string>('GOOGLE_CALLBACK_URL')?.trim();
    if (explicit) return explicit;
    const apiBase =
      this.config.get<string>('API_PUBLIC_URL')?.trim() ??
      'http://localhost:4000/api';
    return `${apiBase.replace(/\/$/, '')}/auth/google/callback`;
  }

  /** قيمة عشوائية تُحفظ في كوكي وتُطابَق عند العودة — حماية من CSRF. */
  createState(): string {
    return randomBytes(16).toString('hex');
  }

  authorizeUrl(state: string): string {
    if (!this.isConfigured) {
      throw new ServiceUnavailableException(
        'تسجيل الدخول عبر قوقل غير مفعّل على هذا الخادم',
      );
    }
    const params = new URLSearchParams({
      client_id: this.clientId!,
      redirect_uri: this.callbackUrl(),
      response_type: 'code',
      scope: SCOPES,
      state,
      // نطلب اختيار الحساب صراحةً بدل الدخول الصامت بآخر حساب مستخدَم
      prompt: 'select_account',
    });
    return `${AUTH_ENDPOINT}?${params.toString()}`;
  }

  /**
   * يبادل `code` برمز الهوية ويستخرج الملف الشخصي.
   *
   * لا نتحقق من توقيع `id_token`: استلمناه في ردّ مباشر من قوقل عبر TLS على
   * اتصال بدأناه نحن، لا من المتصفح — فمصدره مضمون. التحقق من التوقيع ضروري
   * فقط حين يصل الرمز من العميل.
   */
  async exchangeCode(code: string): Promise<GoogleProfile> {
    const response = await fetch(TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: this.clientId!,
        client_secret: this.clientSecret!,
        redirect_uri: this.callbackUrl(),
        grant_type: 'authorization_code',
      }),
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => '');
      this.logger.error(`فشل تبادل رمز قوقل (${response.status}): ${detail}`);
      throw new UnauthorizedException('تعذّر إكمال الدخول عبر قوقل');
    }

    const payload = (await response.json()) as { id_token?: string };
    if (!payload.id_token) {
      throw new UnauthorizedException('استجابة قوقل بلا رمز هوية');
    }

    return this.readIdToken(payload.id_token);
  }

  private readIdToken(idToken: string): GoogleProfile {
    const segment = idToken.split('.')[1];
    if (!segment) throw new UnauthorizedException('رمز هوية قوقل غير صالح');

    const claims = JSON.parse(
      Buffer.from(segment, 'base64url').toString('utf8'),
    ) as {
      sub?: string;
      email?: string;
      email_verified?: boolean | string;
      name?: string;
      picture?: string;
    };

    if (!claims.sub || !claims.email) {
      throw new UnauthorizedException('حساب قوقل بلا بريد إلكتروني');
    }

    return {
      googleId: claims.sub,
      email: claims.email.toLowerCase(),
      // قوقل يرسلها أحياناً نصاً "true" لا قيمة منطقية
      emailVerified:
        claims.email_verified === true || claims.email_verified === 'true',
      fullName: claims.name?.trim() || claims.email.split('@')[0] || 'مستخدم',
      avatarUrl: claims.picture,
    };
  }
}
