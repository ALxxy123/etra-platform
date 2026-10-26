import type {
  Attempt,
  AttemptView,
  CommandResponse,
  SimulationEvent,
  Verification,
} from "./types";
import { initialState, evaluate } from "./scenarios";
import { execute } from "./cli";
import { canonicalJson } from "./state";
import { stateFromDefinition, evaluateDefinition, executeWithReference, metadata, type LabDefinition } from './authoring';

export class SimulationError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
function event(
  a: Attempt,
  type: SimulationEvent["type"],
  extra: Partial<SimulationEvent> = {},
) {
  a.events.push({
    sequence: a.events.length + 1,
    type,
    at: new Date().toISOString(),
    generation: a.generation,
    ...extra,
  });
}
export function newAttempt(
  id: string,
  userId: string,
  scenarioId: string,
  definition?: LabDefinition,
): Attempt {
  const state = definition ? stateFromDefinition(definition) : initialState(scenarioId);
  const a: Attempt = {
    id,
    userId,
    scenarioId,
    state,
    revision: 0,
    generation: 0,
    status: "active",
    startedAt: new Date().toISOString(),
    sessions: Object.fromEntries(
      Object.keys(state.devices).map((id) => [id, { mode: "user" as const }]),
    ),
    events: [],
    ...(definition ? { definition: structuredClone(definition), scenario: metadata(definition, scenarioId) } : {}),
  };
  event(a, "start");
  return a;
}
export function publicView(a: Attempt): AttemptView {
  const { userId: _userId, events: _events, definition: _definition, ...view } = a;
  return structuredClone(view);
}
function guard(a: Attempt, expected: number) {
  if (a.status !== "active")
    throw new SimulationError(409, "تم تسليم المحاولة. ابدأ محاولة جديدة.");
  if (a.revision !== expected)
    throw new SimulationError(
      409,
      "تغيّرت المحاولة. حدّث الحالة ثم حاول مجددًا.",
    );
  if (a.events.length >= 5000)
    throw new SimulationError(
      429,
      "بلغت المحاولة حد الأوامر. ابدأ محاولة جديدة.",
    );
}
export function commandAttempt(
  a: Attempt,
  deviceId: string,
  command: string,
  expected: number,
): CommandResponse {
  guard(a, expected);
  if (!a.state.devices[deviceId])
    throw new SimulationError(404, "الجهاز غير موجود");
  const result = a.definition ? executeWithReference(a.state, deviceId, a.sessions[deviceId], command, a.definition.commands) : execute(a.state, deviceId, a.sessions[deviceId], command);
  a.revision++;
  event(a, "command", { deviceId, command, ok: result.ok });
  return { attempt: publicView(a), result };
}
export function resetAttempt(a: Attempt, expected: number): AttemptView {
  guard(a, expected);
  a.state = a.definition ? stateFromDefinition(a.definition) : initialState(a.scenarioId);
  a.generation++;
  a.revision++;
  a.sessions = Object.fromEntries(
    Object.keys(a.state.devices).map((id) => [id, { mode: "user" as const }]),
  );
  delete a.evaluation;
  event(a, "reset");
  return publicView(a);
}
export function submitAttempt(a: Attempt, expected: number): AttemptView {
  guard(a, expected);
  a.evaluation = a.definition ? evaluateDefinition(a.definition, a.state) : evaluate(a.scenarioId, a.state);
  a.status = "submitted";
  a.revision++;
  event(a, "submit");
  return publicView(a);
}
/** Replays server-only events. This is a consistency check, not a browser-supplied grade receipt. */
export function verifyAttempt(a: Attempt): Verification {
  let verified = false;
  try {
    const replay = newAttempt(a.id, a.userId, a.scenarioId, a.definition);
    if (
      a.events[0]?.type !== "start" ||
      a.events[0]?.sequence !== 1 ||
      a.events[0]?.generation !== 0
    )
      throw new Error("Invalid start");
    for (const [i, e] of a.events.slice(1).entries()) {
      if (e.sequence !== i + 2) throw new Error("Invalid sequence");
      if (e.type === "command" && e.deviceId && e.command !== undefined) {
        const r = commandAttempt(
          replay,
          e.deviceId,
          e.command,
          replay.revision,
        );
        if (r.result.ok !== e.ok) throw new Error("Invalid command result");
      } else if (e.type === "reset") resetAttempt(replay, replay.revision);
      else if (e.type === "submit") submitAttempt(replay, replay.revision);
      else throw new Error("Invalid event");
      if (e.generation !== replay.generation)
        throw new Error("Invalid generation");
    }
    verified =
      replay.revision === a.revision &&
      replay.generation === a.generation &&
      replay.status === a.status &&
      canonicalJson(replay.state) === canonicalJson(a.state) &&
      canonicalJson(replay.sessions) === canonicalJson(a.sessions) &&
      canonicalJson(replay.evaluation) === canonicalJson(a.evaluation);
  } catch {
    verified = false;
  }
  return {
    attemptId: a.id,
    verified,
    status: a.status,
    ...(verified && a.evaluation
      ? { evaluation: structuredClone(a.evaluation) }
      : {}),
  };
}
