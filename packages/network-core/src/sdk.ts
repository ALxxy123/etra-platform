import type {
  AttemptView,
  CommandResponse,
  Scenario,
  SimulatorClient,
  SimulationEvent,
  Verification,
} from "./types";

export type LabTransport = <T>(
  method: "GET" | "POST",
  path: string,
  body?: unknown,
) => Promise<T>;
/** Browser/React/iframe hosts can supply their existing authenticated transport. Never accepts state or grades. */
export function createSimulatorClient(
  request: LabTransport,
  courseId?: string,
): SimulatorClient {
  const route = (id: string) =>
    `/network-labs/attempts/${encodeURIComponent(id)}`;
  return {
    scenarios: () => request<Scenario[]>("GET", "/network-labs/scenarios"),
    list: () => request<AttemptView[]>("GET", "/network-labs/attempts"),
    create: (scenarioId) =>
      request<AttemptView>("POST", "/network-labs/attempts", {
        scenarioId,
        ...(courseId ? { courseId } : {}),
      }),
    get: (id) => request<AttemptView>("GET", route(id)),
    command: (id, deviceId, command, revision) =>
      request<CommandResponse>("POST", `${route(id)}/commands`, {
        deviceId,
        command,
        revision,
      }),
    reset: (id, revision) =>
      request<AttemptView>("POST", `${route(id)}/reset`, { revision }),
    submit: (id, revision) =>
      request<AttemptView>("POST", `${route(id)}/submit`, { revision }),
    events: (id) => request<SimulationEvent[]>("GET", `${route(id)}/events`),
    verify: (id) => request<Verification>("GET", `${route(id)}/verify`),
  };
}
