import { reconcileSignOutAudits } from "./sessions";
import { correctSharedLoanLocations } from "./borrower-location";
import {mergeReceipts} from "./receipt-archive";
import {mergeRegister,linkLegacy} from "./register-archive";
import {mergeHistory} from "./portable-history";
import {insertRows} from "./batch-insert";
import {correctArchivedLocations} from "./restore-corrections";
import {publishFiles} from "./file-publication";
import path from "node:path";
import { getTableColumns, sql, and, eq, isNull } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import {
  db, withRestore, maintenanceTable, userSessionsTable,
  orgSettingsTable,
  orgUsersTable,
  mediaAssetsTable,
  documentAssetsTable,
  locationsTable,
  artworksTable,
  movementsTable,
  entryExitsTable,
  conditionReportsTable,
  loansTable,
  valuationsTable,
  auditLogsTable,
  rightsHistoryTable,
  acquisitionsTable,
  locationAuditsTable,
  documentationPlansTable,
  incidentsTable,
  checklistProgressTable,
  loanObjectsTable,
  counterpartiesTable,
  authoritiesTable,
  artworkAuthoritiesTable,
  artworkRelationsTable,
  exhibitionsTable,
  artworkDescriptionsTable,
  provenanceEntriesTable,
  shipmentsTable,
  insuranceClaimsTable,
  insuranceClaimObjectsTable,
  exhibitionVenuesTable,
  exhibitionObjectsTable,
  exhibitionRecordsTable,
  entryExitObjectsTable,
  collectionUsesTable,
  collectionReviewsTable,
  conservationTreatmentsTable,
  insurancePoliciesTable,
  emergencyPlansTable,
  reproductionRecordsTable,
  migrationBatchesTable,
  importOperationsTable,
} from "@workspace/db";
import { ensureSystemDirs } from "./backup-paths";
import type { BackupArchivePayload } from "./backup-codec";
import type { ArchiveContents } from "./archive-container";
import { validateArchiveIntegrity } from "./backup-integrity";
import { recordAuditEvent } from "./audit";

/**
 * Automatically converts every timestamp column on a Drizzle PgTable from ISO string to Date (N3).
 * Never relies on hand-maintained column name lists that can drift from schema.
 */
export function hydrateTableDates(
  table: PgTable,
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  const cols = getTableColumns(table);
  const tsKeys = Object.entries(cols)
    .filter(([, col]) => col.dataType === "date" || col.columnType === "PgTimestamp")
    .map(([key]) => key);

  return rows.map((row) => {
    const out: Record<string, unknown> = { ...row };
    for (const col of tsKeys) {
      if (typeof out[col] === "string" && out[col]) {
        const d = new Date(out[col] as string);
        if (!Number.isNaN(d.getTime())) out[col] = d;
      }
    }
    return out;
  });
}
import {nameRightsActor} from "./publication-policy";
import {recoverDestination,sameInstallation,type RecoveryOptions} from "./recovery-policy";
type RestoreEvent = Omit<Parameters<typeof recordAuditEvent>[0],"tx">;
type RestoreReport = { auditConflicts: number; rightsConflicts: number };
/** Runs inside the replacing transaction, last. */
type OnCommit = (tx: Parameters<Parameters<typeof db.transaction>[0]>[0], report: RestoreReport) => Promise<void>;
export function restoreBackupArchiveTransactional(archive: BackupArchivePayload,event?:RestoreEvent,options?:RecoveryOptions,contents?:ArchiveContents,onCommit?:OnCommit) {
  return withRestore(owner=>executeRestoreBackupArchiveTransactional(archive,owner,event,options,contents,onCommit));
}
async function executeRestoreBackupArchiveTransactional(archive:BackupArchivePayload,owner:string,event?:RestoreEvent,options?:RecoveryOptions,contents?:ArchiveContents,onCommit?:OnCommit) {
  const { data: d } = validateArchiveIntegrity(archive,contents);
  correctArchivedLocations(d,archive.appVersion);
  const local=await sameInstallation(archive);
  ensureSystemDirs();

  const genId = owner.slice(0,12);
  const stripGenPrefix = (name: string) => name.replace(/^gen-[a-f0-9]{12}-/, "");
  const genName = (name: string) => `gen-${genId}-${stripGenPrefix(path.basename(name))}`;

  const mediaMap = archive.files?.media ?? {};
  const docsMap = archive.files?.documents ?? {};
  const mediaRenameMap = new Map<string, string>();
  const docRenameMap = new Map<string, string>();
  const recoveryFiles:Record<string,string> = {};
  const report = {auditConflicts:0,rightsConflicts:0};
  await publishFiles(async stage=>{
    for (const [key,file] of contents?.files ?? []) {
      const targetName = genName(file.name);
      recoveryFiles[`${file.kind}/${targetName}`] = await stage(file.kind,targetName,{digest:file.hash,read:()=>contents!.read(key)});
      (file.kind==="media" ? mediaRenameMap : docRenameMap).set(file.name,targetName);
    }
    for (const [name, b64] of Object.entries(mediaMap)) {
      const safe = path.basename(name);
      if (!safe || !b64) continue;
      const buf = Buffer.from(b64, "base64");
      const targetName = genName(safe);
      recoveryFiles[`media/${targetName}`] = await stage("media",targetName,buf);
      mediaRenameMap.set(safe, targetName);
    }

    for (const [name, b64] of Object.entries(docsMap)) {
      const safe = path.basename(name);
      if (!safe || !b64) continue;
      const buf = Buffer.from(b64, "base64");
      const targetName = genName(safe);
      recoveryFiles[`documents/${targetName}`] = await stage("documents",targetName,buf);
      docRenameMap.set(safe, targetName);
    }

    // Rewrite restored DB media/document rows to reference the verified immutable generation files.
    // For legacy inline-base64-only archives (!archive.files), clear unmapped disk paths so serving uses inline bytes cleanly.
    const rewrittenMediaAssets = (d.mediaAssets ?? []).map((m) => {
      const copy = { ...m };
      for (const key of ["displayPath", "display_path", "thumbPath", "thumb_path"]) {
        const rel = copy[key];
        if (typeof rel === "string" && rel.trim()) {
          const mapped = mediaRenameMap.get(path.basename(rel));
          if (mapped) {
            copy[key] = mapped;
          } else if (!archive.files) {
            copy[key] = null;
          }
        }
      }
      return copy;
    });
    const rewrittenDocumentAssets = (d.documentAssets ?? []).map((doc) => {
      const copy:Record<string,unknown> = { ...doc, reviewed:false };
      for (const key of ["storagePath", "storage_path"]) {
        const rel = copy[key];
        if (typeof rel === "string" && rel.trim()) {
          const mapped = docRenameMap.get(path.basename(rel));
          if (mapped) copy[key] = mapped;
          else if (!archive.files) copy[key] = null;
        }
      }
      return copy;
    });

    return async tx=>{
    // Invalidate sessions and commit the recovery marker atomically with replacement data.
    const advanced = await tx.update(maintenanceTable).set({phase:"committed",files:recoveryFiles,
      generation:sql`${maintenanceTable.generation}+1`,updatedAt:new Date()})
      .where(and(eq(maintenanceTable.id,1),eq(maintenanceTable.phase,"restoring"),eq(maintenanceTable.owner,owner))).returning({id:maintenanceTable.id});
    if(advanced.length!==1) throw new Error("Lost maintenance ownership");
    // Old archives may hold impossible dates. They return as they were and are listed for correction.
    await tx.execute(sql`select set_config('mcm.restoring', 'on', true)`);
    // Decisions that end with the replaced catalogue are the act of whoever recovers it.
    await nameRightsActor(tx,event?.req,"recovery");
    await mergeRegister(tx,archive);
    await mergeReceipts(tx,archive);
    await linkLegacy(tx,d.artworks);
    const users=await recoverDestination(tx,d,archive,local,event?.req?.operator?.user.id,options);
    await reconcileSignOutAudits(tx);
    await tx.delete(userSessionsTable);
    // Import references belong to the collection being replaced. They stay as a record.
    await tx.update(importOperationsTable).set({ invalidatedAt: new Date() }).where(isNull(importOperationsTable.invalidatedAt));
    // 1. Delete in strict child-first foreign-key order
    await tx.delete(migrationBatchesTable);
    await tx.delete(insuranceClaimObjectsTable);
    await tx.delete(insuranceClaimsTable);
    await tx.delete(shipmentsTable);
    await tx.delete(reproductionRecordsTable);
    await tx.delete(emergencyPlansTable);
    await tx.delete(insurancePoliciesTable);
    await tx.delete(conservationTreatmentsTable);
    await tx.delete(collectionReviewsTable);
    await tx.delete(collectionUsesTable);
    await tx.delete(loanObjectsTable);
    await tx.delete(entryExitObjectsTable);
    await tx.delete(checklistProgressTable);
    await tx.delete(incidentsTable);
    await tx.delete(documentationPlansTable);
    await tx.delete(locationAuditsTable);
    await tx.delete(acquisitionsTable);
    await tx.delete(exhibitionRecordsTable);
    await tx.delete(exhibitionObjectsTable);
    await tx.delete(exhibitionVenuesTable);
    await tx.delete(exhibitionsTable);
    await tx.delete(movementsTable);
    await tx.delete(entryExitsTable);
    await tx.delete(conditionReportsTable);
    await tx.delete(loansTable);
    await tx.delete(valuationsTable);
    await tx.delete(mediaAssetsTable);
    await tx.delete(documentAssetsTable);
    await tx.delete(provenanceEntriesTable);
    await tx.delete(artworkDescriptionsTable);
    await tx.delete(artworkRelationsTable);
    await tx.delete(artworkAuthoritiesTable);
    await tx.delete(authoritiesTable);
    await tx.delete(artworksTable);
    await tx.delete(locationsTable);
    await tx.delete(counterpartiesTable);
    if (d.orgSettings?.length) await tx.delete(orgSettingsTable);
    if (d.orgUsers?.length) await tx.delete(orgUsersTable);
    // FRESH-14: Revoke all retained API keys on restore so stale keys cannot access newly restored data
    await tx.execute(sql`UPDATE api_keys SET is_revoked = TRUE WHERE is_revoked = FALSE`);
    // F11: Never delete existing audit_logs during restore; keep audit history append-only!

    // 2. Re-insert parent tables first, then child tables (preserving primary keys)
    // Every dataset goes through bounded statements: one insert per dataset
    // exceeds the PostgreSQL protocol at 1,366 fully described artworks.
    const refill=(table:PgTable,rows:Record<string,unknown>[]|undefined)=>
      insertRows(tx,table,rows??[],batch=>hydrateTableDates(table,batch));
    await refill(orgSettingsTable,d.orgSettings?.map(row=>({...row,harvestEnabled:false})));
    if (d.orgUsers?.length) await insertRows(tx,orgUsersTable,users);
    await refill(counterpartiesTable,d.counterparties);
    await refill(locationsTable,d.locations);
    await insertRows(tx,artworksTable,d.artworks,batch=>hydrateTableDates(artworksTable,batch.map(row=>({...row,isPublished:false}))));
    await refill(authoritiesTable,d.authorities);
    await refill(artworkAuthoritiesTable,d.artworkAuthorities);
    await refill(artworkRelationsTable,d.artworkRelations);
    await refill(artworkDescriptionsTable,d.artworkDescriptions);
    await refill(provenanceEntriesTable,d.provenanceEntries);
    await refill(mediaAssetsTable,rewrittenMediaAssets);
    await refill(documentAssetsTable,rewrittenDocumentAssets);
    await refill(movementsTable,d.movements);
    await refill(entryExitsTable,d.entryExits);
    await refill(conditionReportsTable,d.conditionReports);
    await refill(loansTable,d.loans);
    await refill(valuationsTable,d.valuations);
    await refill(exhibitionsTable,d.exhibitions);
    await refill(exhibitionVenuesTable,d.exhibitionVenues);
    await refill(exhibitionObjectsTable,d.exhibitionObjects);
    await refill(exhibitionRecordsTable,d.exhibitionRecords);
    await refill(acquisitionsTable,d.acquisitions);
    await refill(locationAuditsTable,d.locationAudits);
    await refill(documentationPlansTable,d.documentationPlans);
    await refill(incidentsTable,d.incidents);
    await refill(checklistProgressTable,d.checklistProgress);
    await refill(loanObjectsTable,d.loanObjects);
    await refill(entryExitObjectsTable,d.entryExitObjects);
    await refill(collectionUsesTable,d.collectionUses);
    await refill(collectionReviewsTable,d.collectionReviews);
    await refill(conservationTreatmentsTable,d.conservationTreatments);
    await refill(insurancePoliciesTable,d.insurancePolicies);
    await refill(emergencyPlansTable,d.emergencyPlans);
    await refill(reproductionRecordsTable,d.reproductionRecords);
    await refill(migrationBatchesTable,d.migrationBatches);
    await refill(shipmentsTable,d.shipments);
    await refill(insuranceClaimsTable,d.insuranceClaims);
    await refill(insuranceClaimObjectsTable,d.insuranceClaimObjects);
    // An archive from before evidence was linked names no receipt at all. Link only what is certain.
    const unlinked=(rows:Record<string,unknown>[])=>rows.filter(row=>!Object.hasOwn(row,"receiptId")).map(row=>Number(row.id));
    const [moves,reports]=[unlinked(d.movements),unlinked(d.conditionReports)];
    const array=(ids:number[])=>sql`string_to_array(${ids.join(",")},',')::integer[]`;
    if(moves.length||reports.length) await tx.execute(sql`SELECT convert_receipt_evidence(${array(moves)},${array(reports)})`);
    // Both histories survive. A shared serial number does not make two events one.
    report.auditConflicts=await mergeHistory(tx,auditLogsTable,"audit",d.auditLogs??[],archive.installationId);
    report.rightsConflicts=await mergeHistory(tx,rightsHistoryTable,"rights",archive.rights?.entries??[],archive.installationId,archive.rights?.version===3?archive.rights.attributions:[]);

    // 3. Synchronize PostgreSQL serial sequences to MAX(id)
    const tables = [
      "org_settings",
      "org_users",
      "counterparties",
      "authorities",
      "artwork_authorities",
      "artwork_relations",
      "provenance_entries",
      "shipments",
      "insurance_claims",
      "insurance_claim_objects",
      "exhibitions",
      "exhibition_venues",
      "exhibition_objects",
      "exhibition_records",
      "locations",
      "media_assets",
      "document_assets",
      "artworks",
      "movements",
      "entry_exits",
      "condition_reports",
      "loans",
      "valuations",
      "acquisitions",
      "location_audits",
      "documentation_plans",
      "incidents",
      "checklist_progress",
      "collection_uses",
      "collection_reviews",
      "conservation_treatments",
      "insurance_policies",
      "emergency_plans",
      "reproduction_records",
      "migration_batches",
      "audit_logs",
    ];
    for (const tbl of tables) {
      await tx.execute(
        sql.raw(`SELECT setval(pg_get_serial_sequence('${tbl}', 'id'), COALESCE((SELECT MAX(id) FROM ${tbl}), 1), true)`),
      );
    }

    // F06: Also reconcile custom registrar sequences past restored records so restored DBs never collide
    const customSeqChecks: Array<{ seq: string; query: string }> = [
      {
        seq: "seq_acq_proposal",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(proposal_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM acquisitions WHERE proposal_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_loc_audit",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(audit_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM location_audits WHERE audit_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_incident",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(incident_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM incidents WHERE incident_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_obj_loan",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM artworks WHERE object_number ~ '^L-[0-9]{4}-[0-9]+$'",
      },
      {
        seq: "seq_obj_entry",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM artworks WHERE object_number ~ '^E-[0-9]{4}-[0-9]+$'",
      },
      {
        seq: "seq_obj_temp",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(object_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM artworks WHERE object_number ~ '^T-[0-9]{4}-[0-9]+$'",
      },
      {
        seq: "seq_collection_use",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(use_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM collection_uses WHERE use_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_collection_review",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(review_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM collection_reviews WHERE review_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_conservation_treatment",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(treatment_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM conservation_treatments WHERE treatment_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_insurance_claim",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(claim_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM insurance_claims WHERE claim_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_reproduction",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(reproduction_number, '^.*-', ''), '')::BIGINT), 0) AS m FROM reproduction_records WHERE reproduction_number ~ '-[0-9]+$'",
      },
      {
        seq: "seq_migration_batch",
        query: "SELECT COALESCE(MAX(NULLIF(regexp_replace(batch_code, '^.*-', ''), '')::BIGINT), 0) AS m FROM migration_batches WHERE batch_code ~ '-[0-9]+$'",
      },
    ];
    for (const { seq, query } of customSeqChecks) {
      const r = await tx.execute<{ m: string }>(sql.raw(query));
      const maxNum = Number((r.rows[0] as { m?: string } | undefined)?.m ?? 0);
      if (maxNum > 0) {
        await tx.execute(sql.raw(`SELECT setval('${seq}', GREATEST(${maxNum}, (SELECT last_value FROM ${seq})), true)`));
      }
    }

    // An archive can hold works recorded at another borrower. Its history is kept.
    await correctSharedLoanLocations(tx);
    if (event) await recordAuditEvent({...event, details:{...event.details,...report}, tx});
    await onCommit?.(tx, report);
    };
  },true);
  return report;
}
