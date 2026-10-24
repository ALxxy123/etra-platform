import { createRequire } from 'node:module';
import path from 'node:path';
import { assertSandboxUrl, root } from './ai-support-sandbox-safety.mjs';

assertSandboxUrl(process.env.DATABASE_URL);
if (process.env.AI_SUPPORT_SANDBOX_OPT_IN !== 'synthetic-local-only') throw new Error('Use the dedicated sandbox CLI.');
const require = createRequire(path.join(root, 'apps/api/package.json'));
require('reflect-metadata');
const { Module } = require('@nestjs/common');
const { NestFactory, APP_GUARD } = require('@nestjs/core');
const { ConfigService } = require('@nestjs/config');
const { PassportModule } = require('@nestjs/passport');
const { ThrottlerModule, ThrottlerGuard } = require('@nestjs/throttler');
const source = (file) => require(path.join(root, 'apps/api/dist', file));
const { validateEnv } = source('config/env.validation.js');
const { PrismaService } = source('database/prisma/prisma.service.js');
const { BootcampsService } = source('modules/courses/bootcamps.service.js');
const { KnowledgeService } = source('modules/knowledge/knowledge.service.js');
const { PrismaKnowledgeRepository } = source('modules/knowledge/knowledge.prisma.repository.js');
const { AiSupportController } = source('modules/ai-support/ai-support.controller.js');
const { AiSupportService } = source('modules/ai-support/ai-support.service.js');
const { OpenRouterClient, LlmClient } = source('modules/ai-support/openrouter.client.js');
const { JwtStrategy } = source('modules/auth/strategies/jwt.strategy.js');
const { JwtAuthGuard } = source('common/guards/jwt-auth.guard.js');
const { RolesGuard } = source('common/guards/roles.guard.js');
const { TransformInterceptor } = source('common/interceptors/transform.interceptor.js');
const config = new ConfigService(validateEnv(process.env));
const prisma = new PrismaService();
const notifications = new Proxy({}, { get: () => () => { throw new Error('Outbound notifications are forbidden in this sandbox.'); } });
const bootcamps = new BootcampsService(prisma, notifications);
// Read-only use: the assistant only calls getAnswerable. No knowledge controller, sync or fetch module is loaded.
const knowledge = new KnowledgeService(new PrismaKnowledgeRepository(prisma));
const client = new OpenRouterClient(config);
class SandboxModule {}
Module({
  imports: [PassportModule.register({ defaultStrategy: 'jwt' }), ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 5 }])],
  controllers: [AiSupportController],
  providers: [
    { provide: ConfigService, useValue: config },
    { provide: PrismaService, useValue: prisma },
    { provide: BootcampsService, useValue: bootcamps },
    { provide: LlmClient, useValue: client },
    { provide: OpenRouterClient, useValue: client },
    { provide: AiSupportService, useFactory: () => new AiSupportService(config, client, bootcamps, knowledge) },
    { provide: JwtStrategy, useFactory: () => new JwtStrategy(config, prisma) },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: ThrottlerGuard },
  ],
})(SandboxModule);
const app = await NestFactory.create(SandboxModule, { logger: ['error', 'warn', 'log'] });
app.setGlobalPrefix('api');
app.useGlobalInterceptors(new TransformInterceptor());
app.enableShutdownHooks();
await app.listen(4401, '127.0.0.1');
console.log(`Synthetic-only sandbox listening at http://127.0.0.1:4401/api; AI mode=${config.get('AI_SUPPORT_MODE')}. No AppModule, scheduler, email, payment, WhatsApp, or Discord modules loaded.`);
