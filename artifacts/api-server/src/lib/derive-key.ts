import { scrypt, type ScryptOptions } from "node:crypto";
const maxActive = 4,
  maxPending = 16;
let active = 0;
const pending: Array<() => void> = [];
// Bound the process queue even for non-HTTP work and disconnected callers.
export async function deriveKey(
  input: string,
  salt: string | Buffer,
  size: 32 | 64,
  // Backup keys are derived with these settings, which their files do not record.
  cost: ScryptOptions = { N: 16384, r: 8, p: 1 },
) {
  if (active >= maxActive) {
    if (pending.length >= maxPending)
      throw Object.assign(Error("Please retry shortly."), {
        statusCode: 429,
        code: "RUNTIME_BUSY",
      });
    await new Promise<void>((resolve) => pending.push(resolve));
  } else active++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(input, salt, size, cost, (error, key) =>
        error ? reject(error) : resolve(key),
      ),
    );
  } finally {
    const next = pending.shift();
    if (next) next();
    else active--;
  }
}
