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
const DB_PROBE_CACHE_MS = 1000;
type DatabaseProbeState = 'up' | 'down';

@ApiTags('health')
@Controller()
export class AppController {
  /** تُقرأ مرة واحدة: البصمة لا تتغيّر طوال عمر العملية. */
  private readonly build: BuildInfo = readBuildInfo();
  private databaseProbe: Promise<DatabaseProbeState> | undefined;
  private databaseProbeCache: { state: DatabaseProbeState; expiresAt: number } | undefined;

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

  /**
   * الفحص مشترك بين المسارين وله مهلة استجابة قصيرة. انتهاء المهلة لا يلغي
   * استعلام Prisma، لذلك نبقي الفحص مشغولاً حتى ينتهي الاستعلام الحقيقي:
   * الطلبات التالية تقرأ النتيجة نفسها بدل إضافة استعلامات إلى مجمّع مشبَع.
   */
  private probeDatabase(): Promise<DatabaseProbeState> {
    if (this.databaseProbe) return this.databaseProbe;
    if (this.databaseProbeCache && this.databaseProbeCache.expiresAt > Date.now()) {
      return Promise.resolve(this.databaseProbeCache.state);
    }

    let timer: NodeJS.Timeout;
    // Normalize rejection (including a synchronous adapter error) before sharing it.
    const query = Promise.resolve()
      .then(() => this.prisma.$queryRaw`SELECT 1`)
      .then<DatabaseProbeState, DatabaseProbeState>(() => 'up', () => 'down');
    const response = Promise.race([
      query,
      new Promise<DatabaseProbeState>((resolve) => {
        timer = setTimeout(() => resolve('down'), DB_PROBE_TIMEOUT_MS);
      }),
    ]);
    this.databaseProbe = response;

    void query.then((state) => {
      clearTimeout(timer);
      this.databaseProbeCache = { state, expiresAt: Date.now() + DB_PROBE_CACHE_MS };
      if (this.databaseProbe === response) this.databaseProbe = undefined;
    });
    return response;
  }

  /** سلسلة الوسطاء كما يراها الخادم — لضبط `TRUST_PROXY` (انظر `proxy-chain.ts`). */
  @Roles(ROLES.ADMIN)
  @Get('health/proxy-chain')
  proxyChain(@Req() req: Request) {
    return describeProxyChain(req);
  }
}
