import { and, desc, eq, lt, sql } from "drizzle-orm";
import {
  db,
  artworksTable as works,
  permanentRegisterTable as ledger,
} from "@workspace/db";

const PAGE = 20;
const state = sql<string>`CASE WHEN EXISTS (SELECT 1 FROM permanent_register later WHERE later.register_id=permanent_register.register_id AND later.revision>permanent_register.revision) THEN 'historical'
 WHEN artworks.id IS NULL THEN 'missing'
 WHEN register_is_protected(artworks) AND register_matches(artworks,permanent_register) THEN 'current' ELSE 'conflict' END`;
export async function registerPage(filter: {
  before?: string;
  number?: string;
  conflicts?: string;
}) {
  const number = filter.number?.trim();
  const rows = await db
    .select({ entry: ledger, state })
    .from(ledger)
    .leftJoin(works, eq(works.registerId, ledger.registerId))
    .where(
      and(
        filter.before ? lt(ledger.id, Number(filter.before)) : undefined,
        filter.conflicts ? sql`${state} in ('missing','conflict')` : undefined,
        number
          ? sql`${ledger.registerId} in (select register_id from permanent_register where lower(${number}) in (lower(btrim(object_number)),lower(btrim(accession_number)),lower(btrim(previous_number))))`
          : undefined,
      ),
    )
    .orderBy(desc(ledger.id))
    .limit(PAGE);
  return rows.map(({ entry, state }) => ({
    ...entry,
    createdAt: entry.createdAt.toISOString(),
    state,
  }));
}
