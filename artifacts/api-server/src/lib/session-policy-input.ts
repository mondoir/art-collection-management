import type { SessionPolicy } from "./session-policy";

type Input = Omit<SessionPolicy, "id" | "updatedAt">;
const NUMBERS = {
  maxSessions: [1, 100, true],
  idleMinutes: [5, 43_200, false],
  absoluteHours: [1, 8_760, false],
  adminMaxSessions: [1, 100, true],
  adminIdleMinutes: [5, 43_200, true],
  adminAbsoluteHours: [1, 8_760, true],
  presenceSeconds: [60, 900, false],
} as const;

/** The whole policy is replaced, so every value must be present and in range. */
export function parsePolicy(body: unknown): Input {
  const input = (body ?? {}) as Record<string, unknown>;
  const invalid = (field: string) =>
    Object.assign(Error(`Invalid session policy value: ${field}.`), { statusCode: 400, code: "VALIDATION_ERROR" });
  const output: Record<string, unknown> = {};
  for (const [field, [least, most, optional]] of Object.entries(NUMBERS)) {
    const value = input[field];
    if (value === null && optional) output[field] = null;
    else if (Number.isInteger(value) && (value as number) >= least && (value as number) <= most) output[field] = value;
    else throw invalid(field);
  }
  if (input.overflow !== "replace_oldest" && input.overflow !== "deny") throw invalid("overflow");
  return { ...(output as Omit<Input, "overflow">), overflow: input.overflow };
}
