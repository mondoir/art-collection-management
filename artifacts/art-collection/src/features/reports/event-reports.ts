import { say } from "../../lib/i18n/phrase.ts";
import { Handshake, ScrollText, Stethoscope } from "lucide-react";
import { currencyLabel, fmtDate, human } from "../../lib/format.ts";
import { source, type Report } from "./report.ts";

export const condition: Report = {
  id: "condition",
  icon: Stethoscope,
  get procedure() { return say("Registrar : Condition Checking"); },
  get title() { return say("Condition & Conservation Report"); },
  desc: () => say("Conservator inspection ledger highlighting condition grades, treatment recommendations, urgency priorities, and upcoming inspection deadlines."),
  confidential: false,
  file: "mondoir-cm-condition-conservation-report",
  counts: () => [
    { label: say("condition assessments"), ledger: "condition-reports" },
  ],
  open(ctx) {
    let total = 0,
      treatment = 0,
      urgent = 0;
    return {
      title: say("Condition & Conservation Priority Report"),
      procedure: "Registrar : Condition Checking",
      subtitle: say("Physical stability assessments and conservation queue."),
      columns: [
        "Inspection Date",
        "Accession Number",
        "Object Title",
        "Grade",
        "Priority",
        "Treatment Needed",
        "Treatment Status",
        "Inspector",
        "Next Check Due",
        "Summary",
      ],
      sources: [
        source("condition-reports", {}, (c) => {
          total++;
          if (c.treatmentRecommended) treatment++;
          if (c.priority === "high" || c.priority === "urgent") urgent++;
          return [
            fmtDate(c.inspectionDate),
            c.accessionNumber ?? "",
            c.artworkTitle ?? "",
            human(c.conditionGrade),
            human(c.priority),
            c.treatmentRecommended ? "Yes" : "No",
            human(c.treatmentStatus),
            c.inspectorName,
            fmtDate(c.nextCheckDue),
            c.summary,
          ];
        }),
      ],
      summary: () => [
        { label: say("Assessments"), value: String(total) },
        { label: say("Treatment Needed"), value: String(treatment) },
        { label: say("High / Urgent"), value: String(urgent) },
      ],
    };
  },
};

export const loans: Report = {
  id: "loans",
  icon: Handshake,
  get procedure() { return say("Registrar : Loans & Object Entry / Exit"); },
  get title() { return say("Loans & Custody Receipts Register"); },
  desc: () => say("Combined legal custody ledger covering inward/outward loan agreements plus incoming Entry (E) and outgoing Exit (X) receipts."),
  confidential: true,
  file: "mondoir-cm-loans-custody-register",
  counts: () => [
    { label: "loans", ledger: "loans" },
    { label: say("entry/exit receipts"), ledger: "entry-exits" },
  ],
  open(ctx) {
    let agreements = 0,
      receipts = 0,
      open = 0;
    return {
      title: say("Loans & Custody Receipts Register"),
      procedure: "Registrar : Loans In/Out & Object Entry/Exit",
      subtitle:
        say("Active loans, external custody receipts, and return schedules."),
      amountColumn: 8,
      columns: [
        "Reference",
        "Direction",
        "Status",
        "Object",
        "Partner Institution",
        "Exhibition",
        "Start Date",
        "Return / End Date",
        "Insurance Value",
        "Currency",
        "Courier",
      ],
      sources: [
        source("loans", {}, (l, target) => {
          agreements++;
          if (l.status === "active") open++;
          const linked = (
            l as unknown as {
              linkedObjects?: Array<{
                accessionNumber?: string | null;
                objectNumber?: string | null;
                title?: string | null;
              }>;
            }
          ).linkedObjects;
          const fmtMember = (o: {
            accessionNumber?: string | null;
            objectNumber?: string | null;
            title?: string | null;
          }) =>
            `${o.accessionNumber ?? o.objectNumber ?? ""} ${o.title ?? ""}`.trim();
          const loanObjNum = (l as unknown as { objectNumber?: string | null })
            .objectNumber;
          const objectSummary =
            linked && linked.length > 1
              ? `${linked.length} objects: ${linked.map(fmtMember).join("; ")}`
              : `${l.accessionNumber ?? loanObjNum ?? ""} ${l.artworkTitle ?? ""}`.trim();
          return [
            l.loanNumber,
            human(l.loanType),
            human(l.status),
            objectSummary,
            l.institutionName,
            l.exhibitionTitle ?? "",
            fmtDate(l.startDate),
            fmtDate(l.endDate),
            target === "print" &&
            l.insuranceValueAed != null &&
            String(l.insuranceValueAed).trim()
              ? ctx.money(l.insuranceValueAed, l.currency, true)
              : (l.insuranceValueAed ?? ""),
            l.insuranceValueAed != null &&
            String(l.insuranceValueAed).trim() !== ""
              ? target === "print" ? currencyLabel(l.currency) : (l.currency ?? "").toUpperCase()
              : "",
            l.courierRequired ? "Required" : "Not required",
          ];
        }),
        source("entry-exits", {}, (e) => {
          receipts++;
          if (["received", "dispatched", "open"].includes(e.status)) open++;
          return [
            e.referenceNumber,
            e.recordType === "entry" ? "Object Entry" : "Object Exit",
            human(e.status),
            e.objectSummary,
            e.counterpartyName,
            human(e.reason),
            fmtDate(e.recordedDate),
            fmtDate(e.returnDate),
            "",
            "",
            e.authorizedBy,
          ];
        }),
      ],
      summary: () => [
        { label: say("Loan Agreements"), value: String(agreements) },
        { label: say("Entry / Exit Receipts"), value: String(receipts) },
        { label: say("Open / Active"), value: String(open) },
      ],
    };
  },
};

export const audit: Report = {
  id: "audit",
  icon: ScrollText,
  get procedure() { return say("Registrar : Audit & Documentation Planning"); },
  get title() { return say("Immutable Audit Trail Report"); },
  desc: () => say("Complete user-attributed procedural accountability log for museum accreditation, board governance, and insurer audits."),
  confidential: true,
  file: "mondoir-cm-audit-trail",
  counts: () => [{ label: say("audit events"), ledger: "audit-logs" }],
  open(ctx) {
    let events = 0;
    return {
      title: say("Institutional Procedural Audit Trail"),
      procedure: "Registrar : Audit & Documentation Planning",
      subtitle: say("Immutable user-attributed register of collection actions."),
      columns: ["Timestamp", "Procedure", "Action", "Actor", "Role", "Summary"],
      sources: [
        source("audit-logs", {}, (l) => {
          events++;
          return [
            l.createdAt,
            l.procedure,
            l.action,
            l.actorName ?? l.actorEmail ?? "System",
            l.actorRole ?? "",
            l.summary,
          ];
        }),
      ],
      summary: () => [
        { label: say("Audit Events"), value: String(events) },
        { label: say("Format"), value: "Mondoir Archive v1" },
      ],
    };
  },
};
