import { describe, expect, it } from 'vitest';
import { describeProxyChain } from './proxy-chain';

describe('describeProxyChain', () => {
  it('يعدّ القفزات ويُظهر ما وصل من الوسطاء', () => {
    const out = describeProxyChain({
      ip: '10.0.0.5',
      socket: { remoteAddress: '10.0.0.5' },
      headers: {
        'x-forwarded-for': '203.0.113.9, 172.68.1.1, 89.187.1.1',
        'cf-connecting-ip': '203.0.113.9',
      },
    } as never);

    expect(out).toMatchObject({
      ip: '10.0.0.5',
      forwardedHops: 3,
      cfConnectingIp: '203.0.113.9',
      realIp: null,
    });
  });
});
