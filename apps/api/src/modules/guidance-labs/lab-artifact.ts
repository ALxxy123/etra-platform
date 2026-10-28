import { createHash } from "node:crypto";

const canonical = (value: unknown): string => {
  if (Array.isArray(value)) return "[" + value.map(canonical).join(",") + "]";
  if (value && typeof value === "object")
    return (
      "{" +
      Object.keys(value)
        .sort()
        .map(
          (k) =>
            JSON.stringify(k) +
            ":" +
            canonical((value as Record<string, unknown>)[k]),
        )
        .join(",") +
      "}"
    );
  return JSON.stringify(value);
};
export const artifactHash = (a: {
  userId: string;
  labVersion: number;
  definition: unknown;
  payload: unknown;
}) =>
  createHash("sha256")
    .update(
      canonical({
        userId: a.userId,
        labVersion: a.labVersion,
        definition: a.definition,
        payload: a.payload,
      }),
    )
    .digest("hex");
