import 'reflect-metadata';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  type ArgumentsHost,
  type INestApplication,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import request from 'supertest';
import { AllExceptionsFilter } from '../../common/filters/all-exceptions.filter';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { scrubSentryEvent } from '../../sentry-scrub';
import { JwtStrategy } from '../auth/strategies/jwt.strategy';
import { AiSupportController } from './ai-support.controller';
import { AiSupportService } from './ai-support.service';
import { OpenRouterClient, type AiChatMessage } from './openrouter.client';

// The controller tests never reach the knowledge base; an empty one makes any accidental lookup a non-answer.
const noKnowledge = {
  getAnswerable: async () => ({ status: 'missing' as const, availableLocales: [] as string[] }),
};

// Monitoring is replaced by recorders so the privacy regression below can inspect
// exactly what the exception filter would hand to Sentry. Nothing is sent anywhere.
const monitoring = vi.hoisted(() => ({
  exceptions: [] as unknown[],
  scopeCalls: [] as unknown[],
}));
vi.mock('../../instrument', () => ({ sentryEnabled: true }));
vi.mock('@sentry/nestjs', () => ({
  withScope: (callback: (scope: unknown) => void) =>
    callback({
      setContext: (...args: unknown[]) => monitoring.scopeCalls.push(args),
      setUser: (...args: unknown[]) => monitoring.scopeCalls.push(args),
      setTag: (...args: unknown[]) => monitoring.scopeCalls.push(args),
    }),
  captureException: (error: unknown) => monitoring.exceptions.push(error),
}));

// Deliberately compose only the HTTP/auth/orchestration boundary. Importing
// AppModule would initialize database, queues and other external integrations.
describe('AI support sandbox HTTP boundary (isolated, mocked OpenRouter)', () => {
  let app: INestApplication;
  let mode: string | undefined;
  const secret = 'isolated-ai-support-controller-test-secret';
  const jwt = new JwtService({ secret });
  const users = new Map<string, Record<string, unknown>>();
  const publicBootcamp = {
    course: {
      id: 'public-bootcamp',
      kind: 'BOOTCAMP',
      status: 'PUBLISHED',
      deletedAt: null,
      title: 'معسكر تطوير المنتجات',
      slug: 'product-bootcamp',
      shortDescription: 'معسكر عام تجريبي',
      isFree: false,
      price: 350,
      startsAt: new Date('2026-11-01T12:00:00Z'),
      endsAt: new Date('2026-12-01T12:00:00Z'),
      deliveryMode: 'ONLINE',
    },
    enrollmentOpen: true,
    seatsLeft: 10,
  };
  const bootcamps = {
    listPublished: vi.fn(async () => [publicBootcamp]),
    getBySlug: vi.fn(async () => publicBootcamp),
  };
  const complete = vi.fn(async (messages: readonly AiChatMessage[]) => {
    // Round 2 is recognised by the tool result in history (a trailing language reminder follows it).
    if (messages.some((message) => message.role === 'tool')) {
      return {
        content: 'سعر معسكر تطوير المنتجات 350 ريال.',
        toolCalls: [],
        promptTokens: 40,
        completionTokens: 12,
      };
    }
    return {
      content: null,
      toolCalls: [
        {
          id: 'public-catalog-call',
          type: 'function' as const,
          function: { name: 'list_public_bootcamps', arguments: '{}' },
        },
      ],
      promptTokens: 20,
      completionTokens: 8,
    };
  });

  const token = (role: string, overrides: Record<string, unknown> = {}) => {
    const id = `test-${role.toLowerCase()}`;
    users.set(id, {
      id,
      email: `${role.toLowerCase()}@example.test`,
      fullName: 'Sandbox operator',
      role,
      status: 'ACTIVE',
      sessionVersion: 0,
      ...overrides,
    });
    return jwt.sign({ sub: id, role, sessionVersion: 0 }, { expiresIn: '5m' });
  };
  const post = (
    bearer?: string,
    body: unknown = { question: 'ما سعر المعسكر؟' },
  ) => {
    const pending = request(app.getHttpServer()).post(
      '/api/admin/ai-support/test',
    );
    if (bearer) pending.set('Authorization', `Bearer ${bearer}`);
    return pending.send(body as object);
  };

  beforeEach(async () => {
    mode = 'test';
    users.clear();
    complete.mockClear();
    bootcamps.listPublished.mockClear();
    bootcamps.getBySlug.mockClear();
    const config = new ConfigService({
      JWT_ACCESS_SECRET: secret,
      OPENROUTER_MODEL: 'isolated/mock-model',
    });
    const originalGet = config.get.bind(config);
    vi.spyOn(config, 'get').mockImplementation(((key: string) =>
      key === 'AI_SUPPORT_MODE'
        ? mode
        : originalGet(key)) as typeof config.get);
    const module = await Test.createTestingModule({
      imports: [
        PassportModule.register({ defaultStrategy: 'jwt' }),
        ThrottlerModule.forRoot([{ name: 'default', ttl: 60_000, limit: 120 }]),
      ],
      controllers: [AiSupportController],
      providers: [
        { provide: ConfigService, useValue: config },
        {
          provide: AiSupportService,
          useFactory: () =>
            new AiSupportService(
              config,
              { complete } as never,
              bootcamps as never,
              noKnowledge as never,
            ),
        },
        {
          provide: JwtStrategy,
          useFactory: () =>
            new JwtStrategy(config, {
              user: {
                findFirst: vi.fn(
                  async ({ where }: { where: { id: string } }) =>
                    users.get(where.id) ?? null,
                ),
              },
            } as never),
        },
        // Match the production guard order, including the endpoint's real
        // @Throttle metadata; authorization must happen before orchestration.
        { provide: APP_GUARD, useClass: ThrottlerGuard },
        { provide: APP_GUARD, useClass: JwtAuthGuard },
        { provide: APP_GUARD, useClass: RolesGuard },
      ],
    }).compile();
    app = module.createNestApplication({ logger: false });
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterEach(async () => {
    await app?.close();
    vi.restoreAllMocks();
  });

  it('rejects absent or invalid credentials before calling the model or catalog', async () => {
    expect((await post()).status).toBe(401);
    expect((await post('invalid-token')).status).toBe(401);
    expect(complete).not.toHaveBeenCalled();
    expect(bootcamps.listPublished).not.toHaveBeenCalled();
  });

  for (const role of ['STUDENT', 'MENTOR', 'FINANCE', 'AMBASSADOR']) {
    it(`rejects authenticated ${role} before any LLM or catalog access`, async () => {
      expect((await post(token(role))).status).toBe(403);
      expect(complete).not.toHaveBeenCalled();
      expect(bootcamps.listPublished).not.toHaveBeenCalled();
    });
  }

  it('rejects inactive and revoked admin sessions with the actual JWT strategy', async () => {
    expect((await post(token('ADMIN', { status: 'SUSPENDED' }))).status).toBe(
      401,
    );
    expect((await post(token('ADMIN', { sessionVersion: 1 }))).status).toBe(
      401,
    );
    expect(complete).not.toHaveBeenCalled();
  });

  it('uses the stored role rather than a stale admin claim in a signed token', async () => {
    expect((await post(token('ADMIN', { role: 'STUDENT' }))).status).toBe(403);
    expect(complete).not.toHaveBeenCalled();
    expect(bootcamps.listPublished).not.toHaveBeenCalled();
  });

  it('serves an authenticated admin using only a mocked model and public catalog', async () => {
    const response = await post(token('ADMIN'));
    expect(response.status).toBe(201);
    expect(response.body).toMatchObject({
      reply: 'سعر معسكر تطوير المنتجات 350 ريال.',
      usage: { promptTokens: 60, completionTokens: 20 },
      toolCalls: 1,
      model: 'isolated/mock-model',
    });
    expect(response.body.requestId).toEqual(expect.any(String));
    expect(complete).toHaveBeenCalledTimes(2);
    expect(bootcamps.listPublished).toHaveBeenCalledOnce();
    // JWT identity and claims must never be passed into the model conversation.
    expect(JSON.stringify(complete.mock.calls)).not.toContain(
      'admin@example.test',
    );
    expect(JSON.stringify(complete.mock.calls)).not.toContain(
      'Sandbox operator',
    );
  });

  for (const inactiveMode of [undefined, 'off', 'live']) {
    it(`returns 404 and performs no work when mode is ${String(inactiveMode)}`, async () => {
      mode = inactiveMode;
      expect((await post(token('ADMIN'))).status).toBe(404);
      expect(complete).not.toHaveBeenCalled();
      expect(bootcamps.listPublished).not.toHaveBeenCalled();
    });
  }

  it('rejects malformed, oversized and extra body properties without model calls', async () => {
    const bearer = token('ADMIN');
    for (const body of [
      {},
      { question: '  ' },
      { question: 123 },
      { question: 'x'.repeat(1001) },
      { question: 'ما سعر المعسكر؟', userId: 'another-user' },
    ]) {
      expect((await post(bearer, body)).status).toBe(400);
    }
    expect(complete).not.toHaveBeenCalled();
  });

  it('enforces the five-per-minute sandbox limit before a sixth LLM call', async () => {
    const bearer = token('ADMIN');
    for (let index = 0; index < 5; index++) {
      expect((await post(bearer)).status).toBe(201);
    }
    expect((await post(bearer)).status).toBe(429);
    expect(complete).toHaveBeenCalledTimes(10);
    expect(bootcamps.listPublished).toHaveBeenCalledTimes(5);
  });
});

// The real OpenRouterClient is wired here (not a mock) with a fetch spy, so these
// checks prove that no network request can leave the process in the guarded states.
describe('AI support network boundary (real client, fetch spied, no request ever sent)', () => {
  const catalog = {
    listPublished: vi.fn(async () => []),
    getBySlug: vi.fn(async () => {
      throw new Error('not expected');
    }),
  };
  const build = (values: Record<string, unknown>) => {
    const config = new ConfigService(values);
    const client = new OpenRouterClient(config);
    const service = new AiSupportService(
      config,
      client,
      catalog as never,
      noKnowledge as never,
    );
    return new AiSupportController(config, service);
  };
  const fetchSpy = () =>
    vi.spyOn(globalThis, 'fetch').mockImplementation(() => {
      throw new Error('network access is forbidden in this test');
    });
  afterEach(() => vi.restoreAllMocks());

  for (const mode of ['off', undefined, '', 'live', 'TEST']) {
    it(`sends zero outbound requests and returns 404 when AI_SUPPORT_MODE is ${JSON.stringify(mode)}, even with a key configured`, async () => {
      const spy = fetchSpy();
      const controller = build({
        AI_SUPPORT_MODE: mode,
        OPENROUTER_API_KEY: 'synthetic-key-never-used-0123456789',
      });
      await expect(
        controller.test({ question: 'ما سعر المعسكر؟' }),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(spy).not.toHaveBeenCalled();
      expect(catalog.listPublished).not.toHaveBeenCalled();
    });
  }

  it('fails safely without a key in test mode: controlled 503, no network request, no key material in the error', async () => {
    const spy = fetchSpy();
    const controller = build({ AI_SUPPORT_MODE: 'test' });
    const failure = await controller
      .test({ question: 'ما سعر المعسكر؟' })
      .then(
        () => undefined,
        (error: unknown) => error,
      );
    expect(failure).toBeInstanceOf(ServiceUnavailableException);
    expect(spy).not.toHaveBeenCalled();
    expect(JSON.stringify((failure as ServiceUnavailableException).getResponse()))
      .not.toMatch(/sk-or|authorization|bearer/i);
  });
});

// Permanent privacy regression. Every value below is synthetic. A provider/catalog
// failure that carries the admin's question, a key-shaped string, an email and a phone
// number must not surface in the HTTP response, any logger call, what the exception
// filter hands to monitoring, or what the monitoring scrubber lets through.
describe('AI support privacy: synthetic sensitive values never reach responses, logs or monitoring', () => {
  const CANARIES = [
    'CANARY-QUESTION-TEXT',
    'sk-or-v1-CANARYKEY',
    'person@example.test',
    '+966555000111',
  ];
  const QUESTION = `${CANARIES[0]} ${CANARIES[2]} ${CANARIES[3]} ${CANARIES[1]}`;
  const catalogRow = {
    course: {
      id: 'public-bootcamp',
      kind: 'BOOTCAMP',
      status: 'PUBLISHED',
      deletedAt: null,
      title: 'معسكر عام',
      slug: 'public-bootcamp',
      shortDescription: 'معسكر عام تجريبي',
      isFree: false,
      price: 350,
      startsAt: new Date('2026-11-01T12:00:00Z'),
      endsAt: new Date('2026-12-01T12:00:00Z'),
      deliveryMode: 'ONLINE',
    },
    enrollmentOpen: true,
    seatsLeft: 10,
  };
  const toolRound = (name: string, args: string) => async () => ({
    content: null,
    toolCalls: [
      {
        id: 'call-1',
        type: 'function' as const,
        function: { name, arguments: args },
      },
    ],
    promptTokens: 1,
    completionTokens: 1,
  });

  /** Flattens an error (own props, cause chain, stack) or object graph into one string. */
  const flatten = (value: unknown, seen = new WeakSet<object>()): string => {
    if (value instanceof Error) {
      const record = value as unknown as Record<string, unknown>;
      return [
        value.name,
        value.message,
        value.stack ?? '',
        ...Object.getOwnPropertyNames(value).map((key) =>
          flatten(record[key], seen),
        ),
      ].join('|');
    }
    if (value && typeof value === 'object') {
      if (seen.has(value)) return '';
      seen.add(value);
      const record = value as Record<string, unknown>;
      return Object.keys(record)
        .map((key) => `${key}=${flatten(record[key], seen)}`)
        .join('|');
    }
    return String(value);
  };

  const run = async (scenario: {
    complete?: () => Promise<unknown>;
    catalog?: () => Promise<unknown>;
  }) => {
    const logs: string[] = [];
    for (const method of ['error', 'warn', 'log', 'debug', 'verbose'] as const) {
      vi.spyOn(Logger.prototype, method).mockImplementation(
        (...args: unknown[]) => {
          logs.push(flatten(args));
        },
      );
    }
    const config = new ConfigService({
      AI_SUPPORT_MODE: 'test',
      OPENROUTER_API_KEY: 'synthetic-key-0123456789',
    });
    const catalog = scenario.catalog ?? (async () => [catalogRow]);
    const service = new AiSupportService(
      config,
      {
        complete:
          scenario.complete ??
          (async () => {
            throw new Error(`provider exploded: ${QUESTION}`);
          }),
      } as never,
      { listPublished: catalog, getBySlug: catalog } as never,
      noKnowledge as never,
    );
    const controller = new AiSupportController(config, service);
    const url = `/api/admin/ai-support/test?question=${encodeURIComponent(QUESTION)}`;
    const json = vi.fn();
    const response = { status: vi.fn().mockReturnValue({ json }) };
    const incoming = {
      method: 'POST',
      url,
      user: { id: 'admin-1', role: 'ADMIN' },
      body: { question: QUESTION },
    };
    const host = {
      switchToHttp: () => ({
        getResponse: () => response,
        getRequest: () => incoming,
      }),
    } as unknown as ArgumentsHost;
    let thrown: unknown;
    try {
      await controller.test({ question: QUESTION });
    } catch (error) {
      thrown = error;
    }
    if (thrown) new AllExceptionsFilter().catch(thrown, host);
    // What Sentry would finally transmit for an event built from this same request.
    const scrubbed = scrubSentryEvent({
      request: {
        method: 'POST',
        url: `https://etra.sa${url}`,
        data: { question: QUESTION },
        query_string: `question=${QUESTION}`,
        headers: { authorization: 'Bearer synthetic' },
      },
      user: { id: 'admin-1', email: CANARIES[2] },
      breadcrumbs: [{ message: QUESTION }],
      contexts: { request: { question: QUESTION } },
    });
    return {
      thrown,
      response: flatten(json.mock.calls),
      logs: logs.join('|'),
      monitoring: flatten({
        exceptions: monitoring.exceptions,
        scope: monitoring.scopeCalls,
      }),
      scrubbed: flatten(scrubbed),
    };
  };

  beforeEach(() => {
    monitoring.exceptions.length = 0;
    monitoring.scopeCalls.length = 0;
  });
  afterEach(() => vi.restoreAllMocks());

  it('control: the harness records responses, logs and captures, and would detect a real leak', async () => {
    const result = await run({});
    expect(result.thrown).toBeInstanceOf(ServiceUnavailableException);
    expect(monitoring.exceptions).toHaveLength(1);
    expect(result.response.length).toBeGreaterThan(50);
    expect(result.logs.length).toBeGreaterThan(20);
    expect(result.monitoring).toContain('ServiceUnavailableException');
    expect(flatten(new Error(QUESTION))).toContain(CANARIES[0]);
    expect(flatten({ nested: { text: QUESTION } })).toContain(CANARIES[2]);
  });

  const scenarios: Array<[string, Parameters<typeof run>[0]]> = [
    ['the provider throws an error containing the question', {}],
    [
      'the provider throws a TypeError whose stack carries the values',
      {
        complete: async () => {
          const error = new TypeError(QUESTION);
          error.stack = `TypeError: ${QUESTION}\n    at provider`;
          throw error;
        },
      },
    ],
    [
      'the provider rejects with a cause chain and a response body',
      {
        complete: async () => {
          throw Object.assign(new Error('outer'), {
            cause: new Error(QUESTION),
            response: { body: QUESTION },
          });
        },
      },
    ],
    [
      'the public catalog throws an error containing the values',
      {
        complete: toolRound('list_public_bootcamps', '{}'),
        catalog: async () => {
          throw new Error(`database: ${QUESTION}`);
        },
      },
    ],
    [
      'the model returns malformed tool arguments containing the values',
      {
        complete: toolRound(
          'get_public_bootcamp_by_slug',
          `{"slug": "${QUESTION}`,
        ),
      },
    ],
  ];

  it.each(scenarios)(
    'no synthetic value is exposed when %s',
    async (_name, scenario) => {
      const result = await run(scenario);
      for (const canary of CANARIES) {
        expect(result.response, `response leaked ${canary}`).not.toContain(
          canary,
        );
        expect(result.logs, `logger leaked ${canary}`).not.toContain(canary);
        expect(result.monitoring, `monitoring leaked ${canary}`).not.toContain(
          canary,
        );
        expect(result.scrubbed, `scrubbed event leaked ${canary}`).not.toContain(
          canary,
        );
      }
    },
  );
});
