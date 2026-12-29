import { createHash } from "node:crypto";
import {
  auditLogsTable,
  permanentRegisterTable,
  receiptHistoryTable,
  rightsAttributionsTable,
  rightsHistoryTable,
} from "@workspace/db";
import { rowsOf } from "./archive-writer";
import type { Tx } from "./publication-policy";
import { claimsFor, effectiveActor } from "./rights-attribution";

const PAGE = 250;
const datasets = {
  auditEvents: auditLogsTable,
  rightsDecisions: rightsHistoryTable,
  rightsAttributions: rightsAttributionsTable,
  permanentRegister: permanentRegisterTable,
  sealedReceipts: receiptHistoryTable,
};
/** Network addresses stay in the installation. Everything else is evidence. */
const withheld = new Set(["ipAddress"]);
/** Two people can stand behind one rights event. The names alone do not tell them apart. */
const definitions = {
  rightsDecisions: {
    decision: "What happened to the permission",
    createdAt: "When this event happened",
    actor: "Who caused this event, as first recorded here",
    actorKind:
      "user: a person. system: no person was signed in. unknown: nothing proves who it was",
    reason: "Why, when it was not a decision on the review screen",
    actorEvidence:
      "eventKey of the audit event that identified the actor of an event recorded before actors were",
    effectiveActorKind:
      "actorKind after the statements in rightsAttributions. disputed: they name different actors",
    effectiveActor:
      "Who caused this event, when this record and every later archive agree",
    effectiveReason:
      "The reason, when this record and every later archive agree",
    reviewer: "Who examined and approved the permission",
    reviewedAt: "When the permission was approved",
  },
  rightsAttributions: {
    eventKey: "eventKey of the event in rightsDecisions",
    actor: "Who caused that event, according to an archive restored later",
    sourceInstallation: "Installation whose archive said it",
    createdAt:
      "When the statement was added. The event itself is never changed",
  },
};
/** Rights events with what later archives add about who caused them. */
async function* decisions(
  tx: Tx,
  rows: AsyncIterable<Record<string, unknown>>,
) {
  let page: Record<string, unknown>[] = [];
  const known = async () => {
    const claims = await claimsFor(
      tx,
      page.map((row) => String(row.eventKey)),
    );
    return page.map((row) => {
      const who = effectiveActor(row, claims.get(String(row.eventKey)) ?? []);
      return {
        ...row,
        effectiveActorKind: who.actorKind,
        effectiveActor: who.actor,
        effectiveReason: who.reason,
      };
    });
  };
  for await (const row of rows)
    if (page.push(row) === PAGE) {
      yield* await known();
      page = [];
    }
  yield* await known();
}
/**
 * Complete institutional history for an auditor. It cannot be restored and it
 * grants nothing. Each dataset ends with its count and the SHA-256 of its rows,
 * one JSON line per row, so a reader can prove that none are missing.
 */
export async function* evidence(tx: Tx, signal: AbortSignal) {
  yield (
    ',"restorable":false,"withheldFields":' +
    JSON.stringify([...withheld]) +
    ',"definitions":' +
    JSON.stringify(definitions) +
    ',"data":{'
  );
  const summary: Record<string, { count: number; sha256: string }> = {};
  let separator = "";
  for (const [name, table] of Object.entries(datasets)) {
    yield `${separator}${JSON.stringify(name)}:[`;
    separator = ",";
    const hash = createHash("sha256");
    let count = 0;
    const rows = rowsOf(tx, table, PAGE);
    for await (const row of table === rightsHistoryTable
      ? decisions(tx, rows)
      : rows) {
      signal.throwIfAborted();
      const line = JSON.stringify(
        Object.fromEntries(
          Object.entries(row).filter(([key]) => !withheld.has(key)),
        ),
      );
      hash.update(line + "\n");
      yield (count++ ? "," : "") + line;
    }
    yield "]";
    summary[name] = { count, sha256: hash.digest("hex") };
  }
  yield '},"integrity":' + JSON.stringify(summary);
}
