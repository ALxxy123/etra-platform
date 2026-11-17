import { describe, expect, it } from "vitest";
import { connectionIncidents, type IncidentPresence } from "./live-incidents";
import { connectionDetail } from "./live-admin.service";

const at = (hms: string) => new Date(`2026-11-16T${hms}.000Z`);
const row = (identity: string, joined: string, left: string | null, role = "guest"): IncidentPresence => ({
  identity,
  displayName: identity,
  role,
  joinedAt: at(joined),
  leftAt: left ? at(left) : null,
});

/**
 * The shape of the real 2026-11-16 meeting (anonymised): the host stays, eight
 * guests disappear within 30 s, seven come back within ~15 s, one does not.
 */
const meeting: IncidentPresence[] = [
  row("host", "14:18:53", "14:33:54", "host"),
  row("g1", "14:18:52", "14:26:19"), row("g1", "14:27:04", "14:45:05"),
  row("g2", "13:58:04", "14:26:19"),
  row("g3", "14:11:50", "14:26:34"), row("g3", "14:26:52", "14:40:14"),
  row("g4", "14:02:42", "14:26:39"), row("g4", "14:26:54", "14:46:35"),
  row("g5", "14:25:04", "14:26:39"), row("g5", "14:26:54", "14:47:15"),
  row("g6", "14:04:17", "14:26:44"), row("g6", "14:27:04", "14:48:50"),
  row("g7", "14:18:28", "14:26:44"), row("g7", "14:26:54", "14:35:54"),
  row("g8", "14:20:45", "14:26:49"), row("g8", "14:26:53", "14:46:50"),
];

describe("connection incidents", () => {
  it("finds the mass drop, who came back, and that the host never dropped", () => {
    const [incident, ...rest] = connectionIncidents(meeting, [], at("14:52:49"));
    expect(rest).toEqual([]);
    expect(incident).toMatchObject({
      startedAt: at("14:26:19").toISOString(),
      endedAt: at("14:26:49").toISOString(),
      recoveredAt: at("14:27:04").toISOString(),
      dropped: 8,
      rejoined: 7,
      hostStayed: true,
      platformActions: [],
    });
  });

  it("names a platform action in the same window instead of hiding it", () => {
    const [incident] = connectionIncidents(meeting, [{ action: "ROOM_ROTATED_BY_SYSTEM", createdAt: at("14:26:15") }], null);
    expect(incident?.platformActions).toEqual(["ROOM_ROTATED_BY_SYSTEM"]);
  });

  it("does not treat people leaving at the end, or one person flapping, as an incident", () => {
    const leaving = [
      row("a", "14:00:00", "14:46:35"),
      row("b", "14:00:00", "14:46:50"),
      row("c", "14:00:00", "14:47:15"),
      row("d", "14:00:00", "14:10:00"), row("d", "14:10:02", "14:10:30"), row("d", "14:10:31", "14:10:50"), row("d", "14:10:52", null),
    ];
    expect(connectionIncidents(leaving, [], null)).toEqual([]);
  });

  it("ignores everyone leaving when the room itself ends", () => {
    const ended = [
      row("a", "14:00:00", "14:52:49"), row("a", "14:52:50", null),
      row("b", "14:00:00", "14:52:49"), row("b", "14:52:51", null),
      row("c", "14:00:00", "14:52:50"), row("c", "14:52:52", null),
    ];
    expect(connectionIncidents(ended, [], at("14:52:49"))).toEqual([]);
  });
});

describe("connection report detail", () => {
  it("keeps only the known, typed fields", () => {
    expect(connectionDetail('{"reason":"SIGNAL_CLOSE","downMs":41000,"online":true,"x":1}')).toEqual({ reason: "SIGNAL_CLOSE", downMs: 41000, online: true });
    expect(connectionDetail("not json")).toEqual({ reason: null, downMs: null, online: null });
    expect(connectionDetail(null)).toEqual({ reason: null, downMs: null, online: null });
  });
});
