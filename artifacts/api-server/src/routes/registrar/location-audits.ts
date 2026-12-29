import { Router, type IRouter } from "express";
import { createHash } from "node:crypto";
import { listPage } from "../../lib/page-window";
import { locationNames } from "../../lib/artwork-row";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, artworksTable, locationAuditsTable, movementsTable } from "@workspace/db";
import { reject } from "../../lib/receipt-policy";
import { requirePermission } from "../../lib/auth";
import { recordAuditEvent } from "../../lib/audit";
import { today } from "../../lib/calendar-date";

const router: IRouter = Router();

// --- 2. Physical Location Audits (Audit Procedure & Inventory Verification) ---

router.get("/location-audits", async (req, res, next) => {
  try {
    const rows = await listPage(req, res, locationAuditsTable, locationAuditsTable.createdAt);
    const locMap = await locationNames(rows.map((r) => r.locationId));
    res.json(
      rows.map((r) => ({
        ...r,
        locationName: locMap.get(r.locationId) ?? `Location #${r.locationId}`,
        createdAt: r.createdAt.toISOString(),
        updatedAt: r.updatedAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

/** Identifies the objects a count was made against, whatever their order. */
async function inventoryAt(executor: Pick<typeof db, "select">, locationId: number) {
  const rows = await executor
    .select({ id: artworksTable.id })
    .from(artworksTable)
    .where(and(eq(artworksTable.currentLocationId, locationId), isNull(artworksTable.deletedAt)))
    .orderBy(artworksTable.id);
  const ids = rows.map((r) => r.id);
  return { ids, fingerprint: createHash("sha256").update(ids.join(",")).digest("hex") };
}

router.get("/location-audits/inventory", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const locationId = Number(req.query["locationId"]);
    if (!Number.isInteger(locationId) || locationId <= 0) {
      res.status(400).json({ error: "Valid locationId is required." });
      return;
    }
    res.json(await inventoryAt(db, locationId));
  } catch (err) {
    next(err);
  }
});

router.post("/location-audits", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const b = (req.body ?? {}) as Record<string, unknown>;
    const locationId = Number(b["locationId"]);
    if (!Number.isInteger(locationId) || locationId <= 0) {
      res.status(400).json({ error: "Valid locationId is required." });
      return;
    }

    // R01: Freeze expected-object snapshot INSIDE the transaction and DO NOT mark inventoryVerified until
    // an independent second person signs off via PATCH { verify: true }.
    const ids = (value: unknown) => (Array.isArray(value) && value.every((v) => Number.isInteger(v) && v > 0) && new Set(value).size === value.length ? (value as number[]) : null);
    const submittedFoundIds = ids(b["foundArtworkIds"]);
    const reportedMissing = ids(b["missingArtworkIds"]);
    if (!submittedFoundIds || !reportedMissing || submittedFoundIds.some((id) => reportedMissing.includes(id))) {
      res.status(400).json({ error: "Send foundArtworkIds and missingArtworkIds as lists of distinct objects, with no object in both. Send an empty list where there are none.", code: "COUNT_MARKS_REQUIRED" });
      return;
    }
    const auditDate = typeof b["auditDate"] === "string" && b["auditDate"].trim() ? b["auditDate"].trim() : today();
    const conductedBy = req.operator?.user.fullName ?? "Registrar";
    const unexpectedNotes = typeof b["unexpectedNotes"] === "string" ? b["unexpectedNotes"].trim() : null;

    const year = new Date().getFullYear();
    const seqRes = await db.execute<{ nextval: string }>(sql.raw(`SELECT nextval('seq_loc_audit') AS nextval`));
    const auditNumber = `AUD-${year}-${Number((seqRes.rows[0] as { nextval?: string } | undefined)?.nextval ?? 1)}`;

    const created = await db.transaction(async (tx) => {
      const current = await inventoryAt(tx, locationId);
      if (b["inventory"] !== current.fingerprint)
        reject("The objects at this location changed while you were counting. Check the list again before recording.", 409);
      const expectedIds = current.ids;
      const expectedSet = new Set(expectedIds);
      const validFoundIds = submittedFoundIds.filter((id) => expectedSet.has(id));
      const unexpectedIds = submittedFoundIds.filter((id) => !expectedSet.has(id));
      const validFoundSet = new Set(validFoundIds);
      // Only what someone marked as missing is missing. The rest was not reviewed.
      if (reportedMissing.some((id) => !expectedSet.has(id))) reject("An object marked as missing is not recorded at this location.", 400);
      const missingIds = [...reportedMissing].sort((x, y) => x - y);
      const unreviewed = expectedIds.length - validFoundIds.length - missingIds.length;
      const partialReason = typeof b["partialReason"] === "string" ? b["partialReason"].trim() : "";
      if (unreviewed > 0 && !partialReason) {
        reject(`${unreviewed} object(s) at this location have not been reviewed. Review them, or give a reason for a partial count.`, 400);
      }
      const reviewedIds = [...validFoundIds, ...missingIds];
      const discrepancyStatus =
        missingIds.length > 0 || unexpectedIds.length > 0 || Boolean(unexpectedNotes) ? "open" : "none";

      const [row] = await tx
        .insert(locationAuditsTable)
        .values({
          auditNumber,
          locationId,
          conductedBy,
          conductedByUserId: req.operator?.user.id ?? null,
          verifiedBy: null,
          verifiedByUserId: null,
          verifiedAt: null,
          auditDate,
          // The count covers only what was reviewed, so verification never touches the rest.
          expectedCount: reviewedIds.length,
          foundCount: validFoundIds.length,
          expectedArtworkIdsJson: JSON.stringify(reviewedIds),
          foundArtworkIdsJson: JSON.stringify(validFoundIds),
          missingArtworkIdsJson: missingIds.length > 0 ? JSON.stringify(missingIds) : null,
          unexpectedArtworkIdsJson: unexpectedIds.length > 0 ? JSON.stringify(unexpectedIds) : null,
          unexpectedNotes: unreviewed > 0 ? [`Partial count: ${unreviewed} of ${expectedIds.length} not reviewed. ${partialReason}`, unexpectedNotes].filter(Boolean).join(" | ") : unexpectedNotes,
          discrepancyStatus,
        })
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Audit & Inventory",
        action: "LOCATION_AUDIT",
        entityType: "location_audit",
        entityId: row!.id,
        summary: `Logged physical count ${auditNumber} (pending independent 2nd-person verification): ${validFoundIds.length}/${reviewedIds.length} reviewed found (${unreviewed} not reviewed, ${missingIds.length} missing, ${unexpectedIds.length} unexpected).`,
      });

      return row!;
    });

    res.status(201).json({
      ...created,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.patch("/location-audits/:id", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const id = Number(req.params["id"]);
    if (!Number.isInteger(id) || id <= 0) {
      res.status(400).json({ error: "Invalid location audit ID." });
      return;
    }
    const b = (req.body ?? {}) as Record<string, unknown>;
    const actorName = req.operator?.user.fullName ?? "Registrar";
    const actorId = req.operator?.user.id ?? null;

    const DISC_TRANSITIONS: Record<string, Set<string>> = {
      none: new Set(["none"]),
      open: new Set(["open", "investigating", "resolved"]),
      investigating: new Set(["investigating", "resolved"]),
      resolved: new Set(),
    };

    const updated = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(locationAuditsTable)
        .where(eq(locationAuditsTable.id, id))
        .for("update")
        .limit(1);

      if (!existing) {
        throw Object.assign(new Error("Location audit not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (existing.discrepancyStatus === "resolved") {
        throw Object.assign(
          new Error("Resolved location audits are terminal and cannot be modified."),
          { statusCode: 409, code: "TERMINAL_RECORD_IMMUTABLE" },
        );
      }

      let verifiedBy = existing.verifiedBy;
      let verifiedByUserId = existing.verifiedByUserId;
      const isVerifyingNow = b["verify"] === true && !existing.verifiedBy;

      // R01 + F01 + H5: Preserve first authenticated verifier (never overwrite verifier identity on later calls).
      if (b["verify"] === true && !existing.verifiedBy) {
        const isSelf =
          existing.conductedByUserId != null && actorId != null
            ? existing.conductedByUserId === actorId
            : actorName.trim().toLowerCase() === existing.conductedBy.trim().toLowerCase();
        if (isSelf) {
          throw Object.assign(
            new Error("Location audits require an independent second-person verifier (cannot sign off your own audit)."),
            { statusCode: 403, code: "SELF_SIGN_OFF_FORBIDDEN" },
          );
        }
        verifiedBy = actorName;
        verifiedByUserId = actorId;
      }

      const nextDiscrepancyStatus =
        typeof b["discrepancyStatus"] === "string" ? b["discrepancyStatus"].trim() : existing.discrepancyStatus;
      const allowedDisc = DISC_TRANSITIONS[existing.discrepancyStatus] ?? new Set();
      if (!allowedDisc.has(nextDiscrepancyStatus)) {
        throw Object.assign(
          new Error(`Cannot transition discrepancyStatus from '${existing.discrepancyStatus}' to '${nextDiscrepancyStatus}'.`),
          { statusCode: 400, code: "INVALID_STATUS_TRANSITION" },
        );
      }
      const nextResolutionNotes =
        typeof b["resolutionNotes"] === "string" ? b["resolutionNotes"].trim() : existing.resolutionNotes;
      if (nextDiscrepancyStatus === "resolved") {
        if (!verifiedBy) {
          throw Object.assign(
            new Error("An independent second-person verification (verify: true by another user) is required before closing an audit."),
            { statusCode: 400, code: "VERIFICATION_REQUIRED" },
          );
        }
        if (!nextResolutionNotes) {
          throw Object.assign(
            new Error("Documented resolutionNotes are required to close a location audit discrepancy."),
            { statusCode: 400, code: "RESOLUTION_EVIDENCE_REQUIRED" },
          );
        }
      }

      if (isVerifyingNow) {
        const parseIds = (rawJson: string | null): number[] => {
          if (!rawJson) return [];
          try {
            const arr = JSON.parse(rawJson);
            return Array.isArray(arr) ? arr.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
          } catch {
            return [];
          }
        };
        const foundIds = parseIds(existing.foundArtworkIdsJson);
        const missingIds = parseIds(existing.missingArtworkIdsJson);

        // R4-05 & R5-05: Lock all implicated artworks in deterministic ID order BEFORE evaluating newer audits or movements
        // so concurrent verifications and same-day movements serialize cleanly without stale-found overrides.
        const allAuditArtIds = Array.from(new Set([...foundIds, ...missingIds])).sort((a, b) => a - b);
        const staleArtIds = new Set<number>();
        if (allAuditArtIds.length > 0) {
          await tx
            .select({ id: artworksTable.id })
            .from(artworksTable)
            .where(inArray(artworksTable.id, allAuditArtIds))
            .orderBy(sql`${artworksTable.id} ASC`)
            .for("update");

          const newerAudits = await tx
            .select({
              id: locationAuditsTable.id,
              auditDate: locationAuditsTable.auditDate,
              foundArtworkIdsJson: locationAuditsTable.foundArtworkIdsJson,
              missingArtworkIdsJson: locationAuditsTable.missingArtworkIdsJson,
            })
            .from(locationAuditsTable)
            .where(
              and(
                sql`${locationAuditsTable.verifiedBy} IS NOT NULL`,
                sql`(${locationAuditsTable.auditDate} > ${existing.auditDate} OR (${locationAuditsTable.auditDate} = ${existing.auditDate} AND ${locationAuditsTable.id} > ${existing.id}))`,
              ),
            );
          for (const na of newerAudits) {
            for (const aid of [...parseIds(na.foundArtworkIdsJson), ...parseIds(na.missingArtworkIdsJson)]) {
              if (allAuditArtIds.includes(aid)) staleArtIds.add(aid);
            }
          }
          // Detect both strictly later calendar-day movements AND same-day movements created after this audit session
          const newerMovements = await tx
            .select({ artworkId: movementsTable.artworkId })
            .from(movementsTable)
            .where(
              and(
                inArray(movementsTable.artworkId, allAuditArtIds),
                sql`(${movementsTable.movedAt} > ${existing.auditDate} OR (${movementsTable.movedAt} = ${existing.auditDate} AND ${movementsTable.createdAt} > ${existing.createdAt}))`,
              ),
            );
          for (const mv of newerMovements) staleArtIds.add(mv.artworkId);
        }

        const freshFoundIds = foundIds.filter((aid) => !staleArtIds.has(aid));
        const freshMissingIds = missingIds.filter((aid) => !staleArtIds.has(aid));

        // Certify ONLY found objects still at existing.locationId with no newer observation/movement
        if (freshFoundIds.length > 0) {
          await tx
            .update(artworksTable)
            .set({
              inventoryVerified: true,
              lastInventoryDate: existing.auditDate,
              updatedAt: new Date(),
            })
            .where(
              and(
                inArray(artworksTable.id, freshFoundIds),
                eq(artworksTable.currentLocationId, existing.locationId),
                isNull(artworksTable.deletedAt),
                sql`(${artworksTable.lastInventoryDate} IS NULL OR ${artworksTable.lastInventoryDate} <= ${existing.auditDate})`,
              ),
            );
        }
        // Invalidate previously verified objects observed missing (preserving last physical sighting date)
        if (freshMissingIds.length > 0) {
          await tx
            .update(artworksTable)
            .set({
              inventoryVerified: false,
              updatedAt: new Date(),
            })
            .where(
              and(
                inArray(artworksTable.id, freshMissingIds),
                eq(artworksTable.currentLocationId, existing.locationId),
                isNull(artworksTable.deletedAt),
                sql`(${artworksTable.lastInventoryDate} IS NULL OR ${artworksTable.lastInventoryDate} <= ${existing.auditDate})`,
              ),
            );
        }
      }

      const [row] = await tx
        .update(locationAuditsTable)
        .set({
          verifiedBy,
          verifiedByUserId,
          verifiedAt: isVerifyingNow ? new Date() : existing.verifiedAt,
          discrepancyStatus: nextDiscrepancyStatus,
          resolutionNotes: nextResolutionNotes,
          updatedAt: new Date(),
        })
        .where(eq(locationAuditsTable.id, id))
        .returning();

      await recordAuditEvent({
        req,
        tx,
        procedure: "Audit & Inventory",
        action: b["verify"] === true ? "VERIFY_LOCATION_AUDIT" : "UPDATE_LOCATION_AUDIT",
        entityType: "location_audit",
        entityId: id,
        summary: `Updated location audit ${existing.auditNumber} (verifiedBy=${verifiedBy ?? "none"}, discrepancyStatus=${nextDiscrepancyStatus}).`,
      });
      return row!;
    });

    res.json({
      ...updated,
      createdAt: updated.createdAt.toISOString(),
      updatedAt: updated.updatedAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string };
    if (e.statusCode) {
      res.status(e.statusCode).json({ error: e.message, code: e.code });
      return;
    }
    next(err);
  }
});

export default router;
