import { describe, expect, it, vi } from 'vitest';
import { RealtimeGateway } from './realtime.gateway';

function socket() {
  return {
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
          findFirst: vi.fn().mockResolvedValue({ id: 'user-1' }),
        },
      } as never,
    );

    await gateway.handleConnection(client as never);

    expect(client.join).toHaveBeenCalledWith('user:user-1');
    expect(client.disconnect).not.toHaveBeenCalled();
  });
});
