// Where a work lent out is recorded: one location for each borrower and site.
import { createHash } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { db, artworksTable, counterpartiesTable, locationsTable, movementsTable, loansTable, loanObjectsTable } from "@workspace/db";
import { recordAuditEvent } from "./audit";
import { partyKey as borrowerKey, partyLabel } from "./counterparty";
import { today } from "./calendar-date";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
const latin = (name: string) => name.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 8) || "LOAN";

/**
 * The borrower's location at this site, made if there is none in use. An
 * identified borrower has only its own. Records from before parties existed
 * are told apart by the whole name, among locations nobody has identified.
 */
export async function borrowerLocation(tx: Tx, loan: { institutionName: string; counterpartyId?: number | null; counterpartySite?: string | null }): Promise<number> {
  const { institutionName } = loan;
  const id = loan.counterpartyId ?? null;
  const site = loan.counterpartySite ?? null;
  const key = id === null ? borrowerKey(institutionName) : `party ${id} ${borrowerKey(site ?? "")}`;
  // Two dispatches to a new borrower make one location, not two.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('mondoir-borrower-location'), hashtext(${key}))`);
  const places = await tx
    .select({ id: locationsTable.id, building: locationsTable.building, site: locationsTable.counterpartySite })
    .from(locationsTable)
    .where(and(eq(locationsTable.locationType, "external_loan"), isNull(locationsTable.deletedAt), id === null ? isNull(locationsTable.counterpartyId) : eq(locationsTable.counterpartyId, id)))
    .orderBy(asc(locationsTable.id));
  const found = places.find((place) => (id === null ? borrowerKey(place.building) === key : borrowerKey(place.site ?? "") === borrowerKey(site ?? "")));
  if (found) return found.id;
  const party = id === null ? null : (await tx.select().from(counterpartiesTable).where(eq(counterpartiesTable.id, id)))[0]!;
  const base = `EXT-${latin(institutionName)}-${createHash("sha256").update(key).digest("hex").slice(0, 8).toUpperCase()}`;
  const label = [party ? partyLabel(party) : institutionName, site].filter(Boolean).join(", ");
  // An archived location keeps its code, so another is used.
  for (let attempt = 1; ; attempt++) {
    const [made] = await tx
      .insert(locationsTable)
      .values({
        code: attempt === 1 ? base : `${base}-${attempt}`,
        name: `${label} (External Loan)`,
        locationType: "external_loan",
        building: party?.name ?? institutionName,
        room: site,
        counterpartyId: id,
        counterpartySite: site,
        securityTier: "high",
      })
      .onConflictDoNothing({ target: locationsTable.code })
      .returning({ id: locationsTable.id });
    if (made) return made.id;
  }
}

/**
 * For identified loans that are out: works that sit at an external location
 * from before parties existed, which says neither party nor site.
 */
export async function unassignedLocations(tx: Pick<typeof db, "execute">, loans: { id: number; counterpartyId: number | null; status: string; loanType: string }[]) {
  const found = new Map<number, string[]>();
  const out = loans.filter((loan) => loan.loanType === "loan_out" && loan.counterpartyId !== null && (loan.status === "active" || loan.status === "overdue"));
  if (!out.length) return found;
  const ids = sql.join(out.map((loan) => sql`${loan.id}`), sql`, `);
  const { rows } = await tx.execute<{ loan: number; name: string }>(sql`
    SELECT DISTINCT l.id AS loan, p.name FROM loans l
      JOIN artworks a ON a.id = l.artwork_id OR a.id IN (SELECT artwork_id FROM loan_objects WHERE loan_id = l.id)
      JOIN locations p ON p.id = a.current_location_id
    WHERE l.id IN (${ids}) AND a.status = 'on_loan_out' AND p.location_type = 'external_loan' AND p.counterparty_id IS NULL ORDER BY 1, 2`);
  for (const { loan, name } of rows) found.set(loan, [...(found.get(loan) ?? []), name]);
  return found;
}

/**
 * Earlier builds shared a location between borrowers whose names began alike.
 * A work on an active loan that sits at another borrower for that reason is
 * moved to its own, by a new movement. What was recorded before stays.
 */
export async function correctSharedLoanLocations(tx: Tx): Promise<number> {
  const loans = await tx.select().from(loansTable).where(eq(loansTable.loanType, "loan_out"));
  const borrowers = new Set(loans.map((loan) => borrowerKey(loan.institutionName)));
  let corrected = 0;
  for (const loan of loans.filter((row) => (row.status === "active" || row.status === "overdue") && row.counterpartyId === null)) {
    const joined = await tx.select({ id: loanObjectsTable.artworkId }).from(loanObjectsTable).where(eq(loanObjectsTable.loanId, loan.id));
    for (const artworkId of new Set([loan.artworkId, ...joined.map((row) => row.id)])) {
      const [held] = await tx
        .select({ locationId: locationsTable.id, code: locationsTable.code, building: locationsTable.building })
        .from(artworksTable)
        .innerJoin(locationsTable, eq(locationsTable.id, artworksTable.currentLocationId))
        .where(and(eq(artworksTable.id, artworkId), eq(artworksTable.status, "on_loan_out"), eq(locationsTable.locationType, "external_loan")))
        .for("update", { of: artworksTable });
      // Only the shared code with another borrower's name on it. A location
      // that staff renamed is left as they wrote it.
      const other = held && borrowerKey(held.building);
      if (!held || held.code !== `EXT-${latin(loan.institutionName)}` || other === borrowerKey(loan.institutionName) || !borrowers.has(other!)) continue;
      const to = await borrowerLocation(tx, { institutionName: loan.institutionName });
      await tx.insert(movementsTable).values({
        artworkId,
        fromLocationId: held.locationId,
        toLocationId: to,
        movedAt: today(),
        reason: `Correction: loan ${loan.loanNumber} is with ${loan.institutionName}, not ${held.building}`,
        authorizedBy: "System",
        plannedReturnDate: loan.endDate,
      });
      await tx.update(artworksTable).set({ currentLocationId: to, updatedAt: new Date() }).where(eq(artworksTable.id, artworkId));
      await recordAuditEvent({ tx, procedure: "Loans Out", action: "LOAN_LOCATION_CORRECTED", entityType: "artwork", entityId: artworkId, summary: `Loan ${loan.loanNumber}: the recorded location was ${held.building}; it is now ${loan.institutionName}.` });
      corrected++;
    }
  }
  return corrected;
}
