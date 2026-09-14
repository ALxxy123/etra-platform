import { Controller, Get } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { type BuildInfo, readBuildInfo } from './common/build-info';
import { Public } from './common/decorators/public.decorator';
import { PrismaService } from './database/prisma/prisma.service';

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
    let db = 'down';
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      db = 'up';
    } catch {
      db = 'down';
    }
    return { status: 'ok', db, uptime: process.uptime(), ...this.build };
  }
}
