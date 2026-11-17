/**
 * Mass connection drops, reconstructed from SFU-observed presence rows.
 *
 * A "drop" is a presence session that ended and was followed by a new session
 * of the same identity shortly after (a reconnect that the SFU saw as a new
 * participant). When several different people drop within one short window it
 * is one incident — the pattern of a network or media-server interruption, not
 * of people choosing to leave. Platform actions in the same window (removal,
 * block, room rotation) are reported next to it so the two are never confused.
 */

export type IncidentPresence = {
  identity: string;
  displayName: string;
  role: string;
  joinedAt: Date;
  leftAt: Date | null;
};

export type IncidentAudit = { action: string; createdAt: Date };

export type ConnectionIncident = {
  startedAt: string;
  endedAt: string;
  /** Latest re-entry among the people who came back. */
  recoveredAt: string | null;
  dropped: number;
  rejoined: number;
  names: string[];
  /** A host session spanned the whole window without a break. */
  hostStayed: boolean;
  /** Platform actions that disconnect people, recorded in or around the window. */
  platformActions: string[];
};

/** Leaves within this window of the first one belong to the same incident. */
export const INCIDENT_WINDOW_MS = 60_000;
/** A new session within this time after leaving counts as coming back. */
export const REJOIN_WITHIN_MS = 3 * 60_000;
/** A replacement session may be seen up to this long before the old one is noticed gone. */
const REJOIN_OVERLAP_MS = 30_000;
export const INCIDENT_MIN_PEOPLE = 3;
/** Leaves this close to the room's end are the room closing, not a drop. */
const ROOM_END_MARGIN_MS = 10_000;
const DISCONNECTING_ACTIONS = new Set([
  "ROOM_ROTATED_BY_SYSTEM",
  "PARTICIPANT_REMOVED",
  "PARTICIPANT_BLOCKED",
  "ROOM_ENDED",
  "ROOM_ENDED_BY_SYSTEM",
]);

export function connectionIncidents(
  rows: IncidentPresence[],
  audits: IncidentAudit[],
  endedAt: Date | null,
): ConnectionIncident[] {
  const byIdentity = new Map<string, IncidentPresence[]>();
  for (const row of rows) {
    const list = byIdentity.get(row.identity) ?? [];
    list.push(row);
    byIdentity.set(row.identity, list);
  }
  type Drop = { row: IncidentPresence; at: number; rejoinAt: number | null };
  const drops: Drop[] = [];
  for (const row of rows) {
    if (!row.leftAt) continue;
    const at = row.leftAt.getTime();
    if (endedAt && Math.abs(endedAt.getTime() - at) <= ROOM_END_MARGIN_MS) continue;
    const next = (byIdentity.get(row.identity) ?? [])
      .filter((other) => other !== row)
      .map((other) => other.joinedAt.getTime())
      .filter((joined) => joined > row.joinedAt.getTime() && joined >= at - REJOIN_OVERLAP_MS && joined <= at + REJOIN_WITHIN_MS)
      .sort((a, b) => a - b)[0];
    drops.push({ row, at, rejoinAt: next ?? null });
  }
  drops.sort((a, b) => a.at - b.at);

  const incidents: ConnectionIncident[] = [];
  let i = 0;
  while (i < drops.length) {
    const start = drops[i]!.at;
    let j = i;
    while (j + 1 < drops.length && drops[j + 1]!.at - start <= INCIDENT_WINDOW_MS) j += 1;
    const group = drops.slice(i, j + 1);
    // One entry per person: a flapping client is still one affected person.
    const people = new Map<string, Drop>();
    for (const drop of group) {
      const seen = people.get(drop.row.identity);
      if (!seen || (drop.rejoinAt != null && seen.rejoinAt == null)) people.set(drop.row.identity, drop);
    }
    const came = [...people.values()].filter((d) => d.rejoinAt != null);
    // People leaving together without coming back is the meeting winding down.
    if (people.size >= INCIDENT_MIN_PEOPLE && came.length >= 2) {
      const end = group[group.length - 1]!.at;
      const hostStayed = rows.some(
        (row) =>
          row.role === "host" &&
          row.joinedAt.getTime() <= start &&
          (!row.leftAt || row.leftAt.getTime() >= end),
      );
      const platformActions = [
        ...new Set(
          audits
            .filter((a) => DISCONNECTING_ACTIONS.has(a.action))
            .filter((a) => a.createdAt.getTime() >= start - INCIDENT_WINDOW_MS && a.createdAt.getTime() <= end)
            .map((a) => a.action),
        ),
      ];
      const recovered = came.reduce((max, d) => Math.max(max, d.rejoinAt!), 0);
      incidents.push({
        startedAt: new Date(start).toISOString(),
        endedAt: new Date(end).toISOString(),
        recoveredAt: recovered ? new Date(recovered).toISOString() : null,
        dropped: people.size,
        rejoined: came.length,
        names: [...people.values()].map((d) => d.row.displayName),
        hostStayed,
        platformActions,
      });
      i = j + 1;
    } else {
      i += 1;
    }
  }
  return incidents.reverse();
}
