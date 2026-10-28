import { SimulationError } from "./attempt";
import { SCENARIOS } from "./scenarios";
function object(body: unknown, keys: string[]): Record<string, unknown> {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((k) => !keys.includes(k))
  )
    throw new SimulationError(400, "حقول الطلب غير صالحة");
  return body as Record<string, unknown>;
}
export function revisionBody(body: unknown): { revision: number } {
  const value = object(body, ["revision"]);
  if (!Number.isSafeInteger(value.revision) || Number(value.revision) < 0)
    throw new SimulationError(400, "revision غير صالح");
  return { revision: value.revision as number };
}
export function createBody(body: unknown, allowCustom = false): {
  scenarioId: string;
  courseId?: string;
} {
  const value = object(body, ["scenarioId", "courseId"]);
  if (
    typeof value.scenarioId !== "string" ||
    (!SCENARIOS.some((s) => s.id === value.scenarioId) && !(allowCustom && /^lab:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value.scenarioId)))
  )
    throw new SimulationError(400, "السيناريو غير موجود");
  if (
    value.courseId !== undefined &&
    (typeof value.courseId !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
        value.courseId,
      ))
  )
    throw new SimulationError(400, "courseId غير صالح");
  return {
    scenarioId: value.scenarioId,
    ...(value.courseId ? { courseId: value.courseId as string } : {}),
  };
}
export function commandBody(body: unknown): {
  deviceId: string;
  command: string;
  revision: number;
} {
  const value = object(body, ["deviceId", "command", "revision"]);
  const { revision } = revisionBody({ revision: value.revision });
  if (
    typeof value.deviceId !== "string" ||
    !/^[a-z0-9]{1,32}$/.test(value.deviceId) ||
    typeof value.command !== "string" ||
    value.command.length > 256 ||
    /[^\x20-\x7e]/.test(value.command)
  )
    throw new SimulationError(400, "جهاز أو أمر غير صالح");
  return { deviceId: value.deviceId, command: value.command, revision };
}
