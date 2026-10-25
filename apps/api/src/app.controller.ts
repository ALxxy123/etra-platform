import { Controller, Get, Req, ServiceUnavailableException } from '@nestjs/common';
import { ROLES } from '@etra/constants';
import type { Request } from 'express';
import { ApiTags } from '@nestjs/swagger';
import { type BuildInfo, readBuildInfo } from './common/build-info';
import { Public } from './common/decorators/public.decorator';
import { Roles } from './common/decorators/roles.decorator';
import { describeProxyChain } from './config/proxy-chain';
import { PrismaService } from './database/prisma/prisma.service';

const DB_PROBE_TIMEOUT_MS = 3000;

@ApiTags('health')
@Controller()
export class AppController {
  /** تُقرأ مرة واحدة: البصمة لا تتغيّر طوال عمر العملية. */
  private readonly build: BuildInfo = readBuildInfo();

  constructor(private readonly prisma: PrismaService) {}

  /**
   * `version` و`commit` و`builtAt` تقول **أيّ بناء** يجيب الآن — لا مجرد أن
   * عملية حيّة. هي ما يتحقّق به `scripts/cranl-deploy.mjs` و
   * `scripts/verify-production.mjs` من أن النشر وصل فعلاً.
   */
  @Public()
  @Get('health')
  async health(): Promise<{ status: string; db: string; uptime: number } & BuildInfo> {
    const db = await this.probeDatabase();
    return { status: 'ok', db, uptime: process.uptime(), ...this.build };
  }

  /**
   * جاهزية: 503 إن سقطت القاعدة. منفصلة عن `health` عمداً — هذه الأخيرة تبقى 200 لأن
   * منصّة النشر قد تعيد تشغيل الحاوية عند فشل فحصها، وإعادة التشغيل لا تُصلح قاعدة ساقطة.
   * ضع مراقب التوقّف على هذا المسار.
   */
  @Public()
  @Get('health/ready')
  async ready(): Promise<{ status: string; db: string } & BuildInfo> {
    const db = await this.probeDatabase();
    if (db !== 'up') throw new ServiceUnavailableException({ status: 'degraded', db, ...this.build });
    return { status: 'ready', db, ...this.build };
  }

  /** مهلة قصيرة: مجمّع اتصالات مشبَع كان يعلّق الفحص بدل أن يُبلغ عن نفسه. */
  private async probeDatabase(): Promise<'up' | 'down'> {
    let timer: NodeJS.Timeout | undefined;
    try {
      await Promise.race([
        this.prisma.$queryRaw`SELECT 1`,
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('database probe timed out')), DB_PROBE_TIMEOUT_MS);
        }),
      ]);
      return 'up';
    } catch {
      return 'down';
    } finally {
      clearTimeout(timer);
    }
  }

  /** سلسلة الوسطاء كما يراها الخادم — لضبط `TRUST_PROXY` (انظر `proxy-chain.ts`). */
  @Roles(ROLES.ADMIN)
  @Get('health/proxy-chain')
  proxyChain(@Req() req: Request) {
    return describeProxyChain(req);
  }
}
