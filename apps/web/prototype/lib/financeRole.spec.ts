import { afterEach, expect, it, vi } from 'vitest';
import { roleFromBackend, dashboardPathForRole, readEtraRole, profilePathForRole } from './cartStorage';
afterEach(() => vi.unstubAllGlobals());
it('routes finance logins and profiles to finance', () => {
  const role = roleFromBackend('FINANCE');
  expect(role).toBe('finance');
  expect(dashboardPathForRole(role)).toBe('/finance');
  expect(profilePathForRole(role)).toBe('/finance');
});
it('restores the finance role from browser storage', () => {
  vi.stubGlobal('window', {});
  vi.stubGlobal('localStorage', { getItem: () => 'finance' });
  expect(readEtraRole()).toBe('finance');
});
