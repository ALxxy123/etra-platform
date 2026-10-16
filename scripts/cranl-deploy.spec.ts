import { describe, expect, it } from 'vitest';
import { decodeToolResponse, deploymentStatus, isNewDeployment, trafficMatches } from './cranl-deploy.mjs';

describe('CranL response compatibility', () => {
  it('reads structured JSON and text MCP responses', () => {
    const data = { deployments: [{ id: 'new', status: 'succeeded' }] };
    expect(decodeToolResponse(JSON.stringify({ result: { structuredContent: data } }))).toEqual(data);
    expect(decodeToolResponse(JSON.stringify({ result: { content: [{ type: 'text', text: JSON.stringify(data) }] } }))).toEqual(data);
  });

  it('ignores SSE notifications before the final response', () => {
    const events = 'event: message\ndata: {"method":"notifications/progress"}\n\n'
      + 'event: message\ndata: {"result":{"structuredContent":{"ok":true}}}\n\n';
    expect(decodeToolResponse(events)).toEqual({ ok: true });
  });

  it.each([
    { error: { message: 'private provider details' } },
    { result: { isError: true, content: [{ type: 'text', text: 'private provider details' }] } },
    { result: { structuredContent: { success: false } } },
    { result: { content: [{ type: 'text', text: '{"error":"failure"}' }] } },
  ])('rejects errors without echoing provider details', (response) => {
    expect(() => decodeToolResponse(JSON.stringify(response))).toThrow(/CranL/);
    try { decodeToolResponse(JSON.stringify(response)); } catch (error) {
      expect((error as Error).message).not.toContain('private provider details');
    }
  });

  it('recognizes current and historical completion statuses', () => {
    expect(deploymentStatus('succeeded')).toBe('succeeded');
    expect(deploymentStatus('done')).toBe('succeeded');
    expect(deploymentStatus('failed')).toBe('failed');
    expect(deploymentStatus('queued')).toBe('pending');
  });

  it('never accepts the previous successful deployment or another operation', () => {
    expect(isNewDeployment({ id: 'old' }, 'old')).toBe(false);
    expect(isNewDeployment({ id: 'other' }, 'old', 'requested')).toBe(false);
    expect(isNewDeployment({ id: 'requested' }, 'old', 'requested')).toBe(true);
  });
});

describe('deployment provenance', () => {
  const before = { version: '1.39.0', builtAt: '2026-10-16T10:00:00Z', uptime: 9000 };
  const after = { db: 'up', version: '1.39.1', builtAt: '2026-10-16T11:00:00Z', uptime: 1 };

  it('requires the expected commit when the server supplies one', () => {
    expect(trafficMatches({ ...after, commit: 'abcdef123456' }, before, 'abcdef1', undefined)).toBe(true);
    expect(trafficMatches({ ...after, commit: '123456789abc' }, before, 'abcdef1', '1.39.1')).toBe(false);
  });

  it('permits only an explicit new version with a newer build when SHA is missing', () => {
    expect(trafficMatches(after, before, 'abcdef1', '1.39.1')).toBe(true);
    expect(trafficMatches(after, before, undefined, undefined)).toBe(false);
    expect(trafficMatches({ ...after, version: before.version }, before, undefined, before.version)).toBe(false);
    expect(trafficMatches({ ...after, builtAt: before.builtAt }, before, undefined, '1.39.1')).toBe(false);
    expect(trafficMatches({ ...after, builtAt: 'invalid' }, before, undefined, '1.39.1')).toBe(false);
    expect(trafficMatches(after, null, undefined, '1.39.1')).toBe(false);
    expect(trafficMatches({ ...after, db: 'down' }, before, undefined, '1.39.1')).toBe(false);
  });
});
