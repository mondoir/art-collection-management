import { db } from "@workspace/db";
import { sql } from "drizzle-orm";
import { today } from "./calendar-date";
/**
 * Institutional sequential accession numbering:
 * - Four-digit year of accession followed by a running integer with NO leading zeros (e.g. 2026.1, 2026.2, 2026.3).
 * - Multi-part groups use a part suffix (e.g. 2026.12.1, 2026.12.2).
 * - Never reuses previously allocated numbers (scans all rows including soft-deleted records).
 */
export async function generateNextAccessionNumber(
  targetYear?: number,
  executor: Pick<typeof db, "execute"> = db,
): Promise<string> {
  const year =
    targetYear &&
    Number.isInteger(targetYear) &&
    targetYear >= 1900 &&
    targetYear <= 2999
      ? targetYear
      : Number(today().slice(0, 4));

  const result = await executor.execute<{ accessionNumber: string }>(sql`
   SELECT DISTINCT numbers.value as "accessionNumber" FROM (
    SELECT unnest(array[object_number,accession_number]) FROM artworks
    UNION ALL SELECT unnest(array[object_number,accession_number]) FROM permanent_register
   ) AS numbers(value) WHERE numbers.value LIKE ${`%${year}%`}
  `);
  const existing = result.rows;
  const usedNumbers = new Set(
    existing
      .map((r) => (r.accessionNumber ?? "").trim().toLowerCase())
      .filter(Boolean),
  );
  let maxSeq = 0;

  for (const row of existing) {
    if (!row.accessionNumber) continue;
    // Match optional MDA/org prefix, 4-digit year, dot or slash, running integer, optional part suffix
    const m = row.accessionNumber
      .trim()
      .match(/(?:^[A-Za-z0-9_-]+\s+)?(\d{4})[./-](\d+)(?:[./-]\d+)?$/);
    if (m && Number(m[1]) === year) {
      const seq = parseInt(m[2]!, 10);
      if (Number.isFinite(seq) && seq > maxSeq) {
        maxSeq = seq;
      }
    }
  }

  let nextSeq = maxSeq + 1;
  let candidate = `${year}.${nextSeq}`;
  while (usedNumbers.has(candidate.toLowerCase())) {
    nextSeq += 1;
    candidate = `${year}.${nextSeq}`;
  }
  return candidate;
}

/** Whether another record holds this number now or held it before a renumbering. */
export async function numberInUse(executor: Pick<typeof db, "execute">, number: string, artworkId: number) {
  const former = `previous: ${number}`.toLowerCase();
  const found = await executor.execute(sql`
    SELECT 1 FROM (
      SELECT register_id, object_number, accession_number, other_numbers FROM artworks
      UNION ALL SELECT register_id, object_number, accession_number, other_numbers FROM permanent_register
    ) AS held
    WHERE held.register_id IS DISTINCT FROM (SELECT register_id FROM artworks WHERE id = ${artworkId})
      AND (lower(held.object_number) = lower(${number}) OR lower(held.accession_number) = lower(${number})
        OR ${former} = ANY(string_to_array(lower(held.other_numbers), '; ')))
    LIMIT 1`);
  return found.rows.length > 0;
}
