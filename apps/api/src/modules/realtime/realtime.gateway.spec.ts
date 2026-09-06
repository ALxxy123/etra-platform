import { describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from './realtime.gateway';

function socket() {
  return {
    data: {},
    handshake: { auth: { token: 'token' }, headers: {} },
    join: vi.fn().mockResolvedValue(undefined),
    disconnect: vi.fn(),
  };
}

describe('RealtimeGateway connection authorization', () => {
  it('disconnects a suspended user even when the JWT is still valid', async () => {
    const client = socket();
    const gateway = new RealtimeGateway(
      { verify: vi.fn().mockReturnValue({ sub: 'user-1' }) } as never,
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
      { verify: vi.fn().mockReturnValue({ sub: 'user-1' }) } as never,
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
    data: { sessionVersion: 0 },
    disconnect: vi.fn(),
    emit: vi.fn(),
  };
  const fresh = {
    data: { sessionVersion: 1 },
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
