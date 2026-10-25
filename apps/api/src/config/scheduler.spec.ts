import { describe, expect, it } from 'vitest';
import { schedulerEnabled, schedulerImports } from './scheduler';

describe('scheduler switch', () => {
  it('keeps jobs on unless explicitly disabled, and rejects ambiguous values', () => {
    expect(schedulerEnabled({})).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: 'TRUE' })).toBe(true);
    expect(schedulerEnabled({ SCHEDULER_ENABLED: 'false' })).toBe(false);
    expect(() => schedulerEnabled({ SCHEDULER_ENABLED: '0' })).toThrow('true or false');
    expect(schedulerImports({ SCHEDULER_ENABLED: 'false' })).toEqual([]);
    expect(schedulerImports({})).toHaveLength(1);
  });
});
