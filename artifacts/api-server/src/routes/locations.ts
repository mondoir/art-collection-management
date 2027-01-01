import { Router, type IRouter } from "express";
import { and, count, desc, eq, isNull, lte } from "drizzle-orm";
import { db, locationsTable, artworksTable, movementsTable } from "@workspace/db";
import {
  CreateLocationBody,
  CreateMovementBody,
} from "@workspace/api-zod";
import { recordAuditEvent } from "../lib/audit";
import { requirePermission } from "../lib/auth";
import { isCalendarDate, today } from "../lib/calendar-date";
import { custodyStatusAt, LOCATION_TYPES, locationWord } from "../../../../lib/catalogue-vocabulary.mjs";
import { isViewer, placeForViewer } from "../lib/viewer-scope";

const router: IRouter = Router();

router.get("/locations", async (req, res, next) => {
  try {
    const [locations, held] = await Promise.all([
      db
        .select()
        .from(locationsTable)
        .where(isNull(locationsTable.deletedAt))
        .orderBy(locationsTable.code),
      db
        .select({ id: artworksTable.currentLocationId, objects: count() })
        .from(artworksTable)
        .where(isNull(artworksTable.deletedAt))
        .groupBy(artworksTable.currentLocationId),
    ]);
    const countMap = new Map(held.map((h) => [h.id, h.objects]));

    res.json(
      locations.map((loc) => ({
        ...(isViewer(req) ? placeForViewer(loc) : loc),
        objectCount: countMap.get(loc.id) ?? 0,
        createdAt: loc.createdAt.toISOString(),
      })),
    );
  } catch (err) {
    next(err);
  }
});

router.post("/locations", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = CreateLocationBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid location fields." });
      return;
    }

    const locationType = locationWord(parsed.data.locationType);
    if (!LOCATION_TYPES.includes(locationType)) {
      res.status(400).json({ error: "Choose a location type from the list.", code: "VALIDATION_ERROR" });
      return;
    }

    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(locationsTable)
        .values({
          code: parsed.data.code.trim().toUpperCase(),
          name: parsed.data.name.trim(),
          locationType,
          building: parsed.data.building.trim(),
          floor: parsed.data.floor ?? null,
          room: parsed.data.room ?? null,
          storageUnit: parsed.data.storageUnit ?? null,
          temperatureTargetC: parsed.data.temperatureTargetC ?? null,
          humidityTargetPct: parsed.data.humidityTargetPct ?? null,
          securityTier: locationWord(parsed.data.securityTier),
          notes: parsed.data.notes ?? null,
        })
        .returning();

      if (!row) {
        throw new Error("Failed to create location.");
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Location & Movement Control",
        action: "CREATE_LOCATION",
        entityType: "location",
        entityId: row.id,
        summary: `Registered institutional location ${row.code} (${row.name}).`,
      });

      return row;
    });

    res.status(201).json({
      ...created,
      objectCount: 0,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/movements", requirePermission("canMutateCatalogue"), async (req, res, next) => {
  try {
    const parsed = CreateMovementBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: "Invalid movement record payload." });
      return;
    }

    const data = parsed.data;
    const [targetLoc] = await db
      .select()
      .from(locationsTable)
      .where(eq(locationsTable.id, data.toLocationId))
      .limit(1);

    if (!targetLoc) {
      res.status(404).json({ error: "Destination location not found." });
      return;
    }
    // R08 (F13): Prohibit dispatching to external_loan outside the formal Loans procedure
    if (targetLoc.locationType === "external_loan") {
      res.status(400).json({
        error: "Dispatching an artwork to an external loan location must be executed through the Loans procedure.",
        code: "EXTERNAL_LOAN_REQUIRES_LOAN_WORKFLOW",
      });
      return;
    }

    const todayDate = today();
    const movedAt = data.movedAt || todayDate;
    if (!isCalendarDate(movedAt)) {
      res.status(400).json({ error: "movedAt must be a real YYYY-MM-DD calendar date.", code: "INVALID_DATE" });
      return;
    }
    if (movedAt > todayDate) {
      res.status(400).json({
        error: "Future-dated location movements cannot claim actual physical custody before the transfer occurs.",
        code: "FUTURE_MOVEMENT_NOT_ALLOWED",
      });
      return;
    }

    const actorName = req.operator?.user.fullName ?? "Registrar";

    // F08 + F10 + F13 + R08 + P0-B: Lock artwork row inside transaction, block moves of out-of-care works
    // (deaccessioned, on_loan_out, returned_to_lender), derive historical origin from effective timeline,
    // prevent backdated movements from overwriting current physical location, and write audit atomically.
    const { created, artwork } = await db.transaction(async (tx) => {
      const [art] = await tx
        .select()
        .from(artworksTable)
        .where(and(eq(artworksTable.id, data.artworkId), isNull(artworksTable.deletedAt)))
        .for("update")
        .limit(1);

      if (!art) {
        throw Object.assign(new Error("Artwork not found."), { statusCode: 404, code: "NOT_FOUND" });
      }
      if (art.status === "deaccessioned") {
        throw Object.assign(
          new Error("Deaccessioned works cannot be moved through routine location movements."),
          { statusCode: 409, code: "CUSTODY_LOCKED" },
        );
      }
      if (["returned_to_lender","returned_to_owner"].includes(art.status)) {
        throw Object.assign(
          new Error("Objects returned to their lender are out of custody and require a new authorized Entry/Loan In before moving."),
          { statusCode: 409, code: "CUSTODY_LOCKED" },
        );
      }
      if (art.status === "on_loan_out") {
        throw Object.assign(
          new Error("Objects currently on external loan must be returned via the Loans procedure rather than a routine move."),
          { statusCode: 409, code: "CUSTODY_LOCKED" },
        );
      }

      const [latestExisting] = await tx
        .select({ movedAt: movementsTable.movedAt })
        .from(movementsTable)
        .where(eq(movementsTable.artworkId, art.id))
        .orderBy(desc(movementsTable.movedAt), desc(movementsTable.id))
        .limit(1);

      const isLatestMovement = !latestExisting || movedAt >= latestExisting.movedAt;

      // F13: For backdated historical movements, derive fromLocationId from the timeline at movedAt instead of art.currentLocationId
      let derivedFromLocationId: number | null = art.currentLocationId ?? null;
      if (!isLatestMovement) {
        const [priorMove] = await tx
          .select({ toLocationId: movementsTable.toLocationId })
          .from(movementsTable)
          .where(and(eq(movementsTable.artworkId, art.id), lte(movementsTable.movedAt, movedAt)))
          .orderBy(desc(movementsTable.movedAt), desc(movementsTable.id))
          .limit(1);
        derivedFromLocationId = priorMove?.toLocationId ?? null;
      }

      const nextStatus = custodyStatusAt(targetLoc.locationType);

      const [mov] = await tx
        .insert(movementsTable)
        .values({
          artworkId: art.id,
          fromLocationId: derivedFromLocationId,
          toLocationId: targetLoc.id,
          movedAt,
          reason: data.reason.trim(),
          authorizedBy: actorName,
          handlerName: data.handlerName ?? null,
          plannedReturnDate: data.plannedReturnDate ?? null,
          notes: data.notes ?? null,
        })
        .returning();

      if (isLatestMovement) {
        await tx
          .update(artworksTable)
          .set({
            currentLocationId: targetLoc.id,
            status: nextStatus,
            updatedAt: new Date(),
          })
          .where(eq(artworksTable.id, art.id));
      }

      await recordAuditEvent({
        req,
        tx,
        procedure: "Location & Movement Control",
        action: "MOVE",
        entityType: "artwork",
        entityId: art.id,
        summary: `Moved ${art.accessionNumber ?? art.objectNumber ?? `#${art.id}`} (${art.title}) to ${targetLoc.code} - ${targetLoc.name}.`,
        actorName,
        details: { toLocationCode: targetLoc.code, fromLocationId: derivedFromLocationId, movedAt, reason: data.reason.trim() },
      });

      return { created: mov!, artwork: art };
    });

    const locations = await db.select().from(locationsTable);
    const locMap = new Map(locations.map((l) => [l.id, l.locationType === "external_loan" ? l.name : `${l.code} - ${l.name}`]));

    res.status(201).json({
      ...created,
      artworkTitle: artwork.title,
      accessionNumber: artwork.accessionNumber,
      fromLocationName: created.fromLocationId
        ? (locMap.get(created.fromLocationId) ?? null)
        : null,
      toLocationName: locMap.get(targetLoc.id) ?? null,
      createdAt: created.createdAt.toISOString(),
    });
  } catch (err) {
    const e = err as { statusCode?: number; code?: string; message?: string } | null;
    if (e?.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      res.status(e.statusCode).json({ error: e.message ?? "Bad request", code: e.code });
      return;
    }
    next(err);
  }
});

export default router;
