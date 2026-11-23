/**
 * "Can this user open the built-in live classroom right now?" — master switch,
 * scheduler, then the access gate: `LIVE_CLASSROOM_ACCESS_MODE=staff` admits every
 * admin/mentor; otherwise the private-test allowlist. Mirrors
 * `LiveClassroomService.allowed()`; session scheduling uses it so a mentor is never
 * offered a delivery mode they could not open. Students are not gated here: an
 * ETRA_LIVE session admits its enrolled participants (`classroomAllowed`, 1.87.5).
 */
export function liveClassroomAvailableFor(
  get: (key: string) => string | undefined,
  user: { id: string; role: string },
): boolean {
  if (get('LIVE_CLASSROOM_ENABLED') !== 'true' || get('SCHEDULER_ENABLED') === 'false') return false;
  if (get('LIVE_CLASSROOM_ACCESS_MODE') === 'staff' && (user.role === 'ADMIN' || user.role === 'MENTOR')) return true;
  return (get('LIVE_CLASSROOM_TEST_USER_IDS') ?? '')
    .split(',')
    .map((id) => id.trim())
    .filter(Boolean)
    .includes(user.id);
}
