import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { Controller, Module, Post, Req } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import request from 'supertest';
import { configureGuidanceLabParser } from './guidance-lab-parser';
@Controller()
class ParserProbe {
  @Post(['auth/login', 'payment/webhook', 'guidance-labs/assets'])
  receive(@Req() req: Request & { rawBody?: Buffer }) {
    return { body: req.body, raw: req.rawBody?.toString('utf8') };
  }
}
@Module({ controllers: [ParserProbe] })
class ParserTestModule {}
describe('bounded guidance parser alongside Nest raw-body parsing', () => {
  let app: NestExpressApplication;
  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(ParserTestModule, {
      rawBody: true,
      logger: false,
    });
    app.setGlobalPrefix('api');
    configureGuidanceLabParser(app);
    await app.init();
  });
  afterAll(async () => {
    await app?.close();
  });
  it('parses login JSON', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'qa@etra.test' });
    expect(r.status).toBe(201);
    expect(r.body.body.email).toBe('qa@etra.test');
  });
  it('accepts a bounded lab document over 100KB', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/guidance-labs/assets')
      .send({ content: 'a'.repeat(110000) });
    expect(r.status).toBe(201);
    expect(r.body.body.content.length).toBe(110000);
  });
  it('retains other routes default body limit', async () => {
    const r = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ content: 'a'.repeat(110000) });
    expect(r.status).toBe(413);
  });
  it('preserves exact signed webhook bytes', async () => {
    const raw = '{ "event": "paid", "n": 1 }';
    const r = await request(app.getHttpServer())
      .post('/api/payment/webhook')
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(r.status).toBe(201);
    expect(r.body.raw).toBe(raw);
    expect(r.body.body.event).toBe('paid');
  });
});
