import { Injectable } from "@nestjs/common";
import type { SfuParticipant } from "./live-room-activity.service";

const SOURCES: Record<number, string> = {
  1: "camera",
  2: "microphone",
  3: "screen_share",
  4: "screen_share_audio",
};

export type ParticipantSnapshot = {
  identity: string;
  name: string;
  role: string;
  joinedAt: string | null;
  canPublish: boolean;
  tracks: { sid: string; source: string; muted: boolean; width: number; height: number }[];
};

export type RoomSnapshot = { observedAt: string; participants: ParticipantSnapshot[] };

function summarize(p: SfuParticipant): ParticipantSnapshot {
  const joinedMs = Number(p.joinedAtMs || 0n) || Number(p.joinedAt || 0n) * 1000;
  return {
    identity: p.identity,
    name: p.name || "مشارك",
    role: p.attributes?.role ?? "participant",
    joinedAt: joinedMs ? new Date(joinedMs).toISOString() : null,
    canPublish: p.permission?.canPublish === true,
    tracks: p.tracks.map((t) => ({
      sid: t.sid,
      source: SOURCES[Number(t.source)] ?? "unknown",
      muted: t.muted,
      width: t.width,
      height: t.height,
    })),
  };
}

/**
 * Health as measured by THIS API process: whether its reconciler completed and
 * how long the SFU RoomService API took to answer, plus the participant list the
 * SFU reported on the last pass. It is not SFU CPU/memory/bandwidth data; that
 * needs a metrics source on the VPS, which this repository does not have.
 */
@Injectable()
export class LiveHealthService {
  private lastSuccessAt = 0;
  private lastFailureAt = 0;
  private consecutiveFailures = 0;
  private sfuLatencyMs: number | null = null;
  private lastFailure: string | null = null;
  private sfuRoomCount: number | null = null;
  private snapshots = new Map<string, RoomSnapshot>();
  private observedThisTick = new Set<string>();

  beginTick() {
    this.observedThisTick.clear();
  }

  observe(roomName: string, participants: SfuParticipant[]) {
    this.observedThisTick.add(roomName);
    this.snapshots.set(roomName, {
      observedAt: new Date().toISOString(),
      participants: participants.map(summarize),
    });
  }

  room(roomName: string | null | undefined) {
    return roomName ? (this.snapshots.get(roomName) ?? null) : null;
  }

  success(sfuLatencyMs: number, sfuRoomCount: number) {
    for (const name of this.snapshots.keys())
      if (!this.observedThisTick.has(name)) this.snapshots.delete(name);
    this.lastSuccessAt = Date.now();
    this.consecutiveFailures = 0;
    this.sfuLatencyMs = Math.round(sfuLatencyMs);
    this.sfuRoomCount = sfuRoomCount;
    this.lastFailure = null;
  }

  failure(reason: "sfu_unreachable" | "unknown") {
    this.lastFailureAt = Date.now();
    this.consecutiveFailures += 1;
    this.lastFailure = reason;
  }

  /** New admissions fail closed when access has not been re-verified recently. */
  healthy(windowMs = 15_000) {
    return Date.now() - this.lastSuccessAt <= windowMs;
  }

  snapshot() {
    return {
      source: "api-reconciler" as const,
      healthy: this.healthy(),
      lastSuccessAt: this.lastSuccessAt ? new Date(this.lastSuccessAt).toISOString() : null,
      lastFailureAt: this.lastFailureAt ? new Date(this.lastFailureAt).toISOString() : null,
      consecutiveFailures: this.consecutiveFailures,
      lastFailure: this.lastFailure,
      sfuApiLatencyMs: this.sfuLatencyMs,
      sfuRoomCount: this.sfuRoomCount,
    };
  }
}
