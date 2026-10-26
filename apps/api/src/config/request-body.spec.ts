import 'reflect-metadata';
import { createHmac } from 'node:crypto';
import { Body, Controller, Module, Post, Req } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request } from 'express';
import { createZodDto, ZodValidationPipe } from 'nestjs-zod';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { configureRequestBodyParsing } from './request-body';

class LoginDto extends createZodDto(z.object({
  email: z.string().email(),
  password: z.string().min(1),
})) {}

@Controller()
class BodyController {
  @Post('auth/login')
  login(@Body() body: LoginDto) {
    return { email: body.email };
  }

  @Post('announcements/admin')
  announcement(@Body() body: { content: string }) {
    return { length: body.content.length };
  }

  @Post('guidance-labs/assets')
  lab(@Body() body: { content: string }) {
    return { length: body.content.length };
  }

  @Post('payments/webhooks/streampay')
  webhook(@Req() req: RawBodyRequest<Request>) {
    return {
      body: req.body,
      signature: createHmac('sha256', 'test-webhook-secret')
        .update(req.rawBody ?? '')
        .digest('hex'),
    };
  }
}

@Module({ controllers: [BodyController] })
class BodyModule {}

describe('production HTTP body parsing', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await NestFactory.create<NestExpressApplication>(BodyModule, {
      rawBody: true,
      logger: false,
    });
    app.setGlobalPrefix('api');
    configureRequestBodyParsing(app);
    app.useGlobalPipes(new ZodValidationPipe());
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('passes JSON credentials to validation and the login controller', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'learner@example.com', password: 'Example-123!' });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ email: 'learner@example.com' });
  });

  it('validates the supplied fields instead of receiving an undefined body', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'invalid', password: '' });
    expect(response.status).toBe(400);
    expect(response.body.errors.map((error: { path: string[] }) => error.path))
      .toEqual([['email'], ['password']]);
  });

  it('accepts announcement imports larger than the ordinary 100kb limit', async () => {
    const content = 'a'.repeat(150 * 1024);
    const response = await request(app.getHttpServer())
      .post('/api/announcements/admin')
      .send({ content });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ length: content.length });
  });

  it('keeps the ordinary 100kb limit on login requests', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/auth/login')
      .send({ email: 'learner@example.com', password: 'a'.repeat(150 * 1024) });
    expect(response.status).toBe(413);
  });

  it('rejects announcement imports larger than 2mb', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/announcements/admin')
      .send({ content: 'a'.repeat(2 * 1024 * 1024) });
    expect(response.status).toBe(413);
  });

  it('accepts lab documents above 100kb alongside announcement imports', async () => {
    const content = 'a'.repeat(150 * 1024);
    const response = await request(app.getHttpServer())
      .post('/api/guidance-labs/assets')
      .send({ content });
    expect(response.status).toBe(201);
    expect(response.body).toEqual({ length: content.length });
  });

  it('rejects lab documents larger than their 2mb allowance', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/guidance-labs/assets')
      .send({ content: 'a'.repeat(2 * 1024 * 1024) });
    expect(response.status).toBe(413);
  });

  it('preserves exact webhook bytes for payment HMAC verification', async () => {
    const raw = '{ "id": "payment-1", "amount": 10.00 }\n';
    const response = await request(app.getHttpServer())
      .post('/api/payments/webhooks/streampay')
      .set('Content-Type', 'application/json')
      .send(raw);
    expect(response.status).toBe(201);
    expect(response.body).toEqual({
      body: JSON.parse(raw),
      signature: createHmac('sha256', 'test-webhook-secret').update(raw).digest('hex'),
    });
  });
});
