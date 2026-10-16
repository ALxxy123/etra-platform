import { afterEach, describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from './realtime.gateway';

function socket() {
  return {
    data: {},
    connected: true,
    handshake: { auth: { token: 'token' }, headers: {} },
    join: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  };
}

afterEach(() => vi.useRealTimers());

describe('RealtimeGateway connection authorization', () => {
  it('disconnects a suspended user even when the JWT is still valid', async () => {
    const client = socket();
    const gateway = new RealtimeGateway(
      { verify: vi.fn().mockReturnValue({ sub: 'user-1', exp: Date.now() / 1000 + 60 }) } as never,
      { getOrThrow: vi.fn().mockReturnValue('jwt-secret') } as never,
      {
        user: {
          findFirst: vi.fn().mockResolvedValue(null),
        },
      } as never,
    );

    await gateway.handleConnection(client as never);

    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
  });

  it('joins only a current active user to their private room', async () => {
    const client = socket();
    const gateway = new RealtimeGateway(
      { verify: vi.fn().mockReturnValue({ sub: 'user-1', exp: Date.now() / 1000 + 60 }) } as never,
      { getOrThrow: vi.fn().mockReturnValue('jwt-secret') } as never,
      {
        user: {
          findFirst: vi
            .fn()
            .mockResolvedValue({ id: 'user-1', sessionVersion: 0 }),
        },
      } as never,
    );

    await gateway.handleConnection(client as never);

    expect(client.join).toHaveBeenCalledWith('user:user-1');
    expect(client.disconnect).not.toHaveBeenCalled();
    gateway.onModuleDestroy();
  });
});

it('does not deliver events to a socket whose session was revoked', async () => {
  const gateway = new RealtimeGateway(
    {} as never,
    {} as never,
    {
      user: { findFirst: vi.fn().mockResolvedValue({ sessionVersion: 1 }) },
    } as never,
  );
  const stale = {
    data: { sessionVersion: 0, expiresAt: Date.now() + 60_000 },
    disconnect: vi.fn(),
    emit: vi.fn(),
  };
  const fresh = {
    data: { sessionVersion: 1, expiresAt: Date.now() + 60_000 },
    disconnect: vi.fn(),
    emit: vi.fn(),
  };
  gateway.server = {
    in: vi
      .fn()
      .mockReturnValue({
        fetchSockets: vi.fn().mockResolvedValue([stale, fresh]),
      }),
  } as never;
  await gateway.emitToUser('user-1', 'private', {});
  expect(stale.disconnect).toHaveBeenCalledWith(true);
  expect(stale.emit).not.toHaveBeenCalled();
  expect(fresh.emit).toHaveBeenCalledWith('private', {});
});

describe('RealtimeGateway token expiry', () => {
  function setup(exp: unknown = Date.now() / 1000 + 60) {
    const client = socket();
    const prisma = { user: { findFirst: vi.fn().mockResolvedValue({ id: 'user-1', sessionVersion: 0 }) } };
    const gateway = new RealtimeGateway(
      { verify: vi.fn().mockReturnValue({ sub: 'user-1', exp }) } as never,
      { getOrThrow: vi.fn().mockReturnValue('jwt-secret') } as never,
      prisma as never,
    );
    return { client, gateway, prisma };
  }

  it.each([undefined, null, NaN, Infinity, Number.MAX_VALUE, '9999999999', 0])('rejects invalid or expired exp %s', async (exp) => {
    const { client, gateway } = setup(exp === undefined ? null : exp);
    await gateway.handleConnection(client as never);
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(client.join).not.toHaveBeenCalled();
    gateway.onModuleDestroy();
  });

  it('disconnects idle sockets exactly when their JWT expires', async () => {
    vi.useFakeTimers();
    const { client, gateway } = setup();
    await gateway.handleConnection(client as never);
    await vi.advanceTimersByTimeAsync(59_999);
    expect(client.disconnect).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    expect(client.disconnect).toHaveBeenCalledWith(true);
    expect(vi.getTimerCount()).toBe(0);
    gateway.onModuleDestroy();
  });

  it('cleans timers when a socket disconnects or the gateway shuts down', async () => {
    vi.useFakeTimers();
    const { client, gateway } = setup();
    await gateway.handleConnection(client as never);
    expect(vi.getTimerCount()).toBe(1);
    gateway.handleDisconnect(client as never);
    expect(vi.getTimerCount()).toBe(0);
    await gateway.handleConnection(socket() as never);
    gateway.onModuleDestroy();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('does not retain a timer if the socket disconnected while authorization awaited', async () => {
    vi.useFakeTimers();
    const { client, gateway } = setup();
    client.join.mockImplementation(async () => { client.connected = false; });
    await gateway.handleConnection(client as never);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('checks expiry again after awaiting the database before delivery', async () => {
    vi.useFakeTimers();
    const { client, gateway, prisma } = setup();
    const emit = vi.fn();
    Object.assign(client, { emit });
    await gateway.handleConnection(client as never);
    // Hold timers to simulate an expiry callback delayed by the event loop.
    vi.setSystemTime(Date.now() + 60_000);
    prisma.user.findFirst.mockResolvedValue({ id: 'user-1', sessionVersion: 0 });
    gateway.server = { in: vi.fn().mockReturnValue({ fetchSockets: vi.fn().mockResolvedValue([client]) }) } as never;
    await gateway.emitToUser('user-1', 'private', { secret: true });
    expect(emit).not.toHaveBeenCalled();
    expect(client.disconnect).toHaveBeenCalledWith(true);
    gateway.onModuleDestroy();
  });
});
