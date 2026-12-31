import { sql } from "drizzle-orm";
import { db } from "@workspace/db";

type Executor = Pick<typeof db, "execute">;

/**
 * The next number of a register. Call it inside the transaction that writes the
 * record, after every check: a sequence does not take a number back, so anything
 * refused after this point leaves a gap in the register.
 */
export async function nextRegisterNumber(tx: Executor, sequence: `seq_${string}`): Promise<number> {
  const result = await tx.execute<{ nextval: string }>(sql`SELECT nextval(${sequence}::regclass) AS nextval`);
  return Number((result.rows[0] as { nextval: string }).nextval);
}
