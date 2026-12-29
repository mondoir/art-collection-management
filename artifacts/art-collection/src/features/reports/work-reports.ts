import { say } from "../../lib/i18n/phrase.ts";
import { Coins, Library, MapPin } from "lucide-react";
import { currencyLabel, fmtDate, groupDecimalByCurrency, human } from "../../lib/format.ts";
import type { Reports } from "./complete";
import { source, type Report, type ReportContext } from "./report.ts";

/** Current value of the works, one exact total for each currency. */
function portfolio(ctx: ReportContext) {
  let totals: { currency: string; total: string }[] = [];
  return {
    add(work: Reports["register"]) {
      const value = {
        currency: work.valuationCurrency ?? "",
        total: work.valuationAed ?? "",
      };
      totals = groupDecimalByCurrency(
        [...totals, value],
        (t) => t.total,
        (t) => t.currency,
      );
    },
    text: () =>
      totals.map((g) => ctx.money(g.total, g.currency)).join(" + ") ||
      ctx.money("0", ctx.currency),
  };
}

export const accession: Report = {
  id: "accession",
  icon: Library,
  get procedure() { return say("Registrar : Acquisition & Accessioning"); },
  get title() { return say("Accession Register"); },
  desc: () => say("Complete permanent catalogue ledger with accession numbers, artist attribution, medium, legal status, locations, and credit lines."),
  confidential: false,
  file: "mondoir-cm-accession-register",
  counts: (ctx) => [
    {
      label: say("accessioned objects"),
      ledger: "register",
      filters: { ...ctx.filters, scope: "accession" },
    },
  ],
  open(ctx) {
    const value = portfolio(ctx);
    let works = 0,
      verified = 0,
      displayed = 0;
    return {
      title: say("Permanent Accession Register"),
      procedure: "Registrar : Acquisition & Accessioning",
      subtitle: say("Official institutional register of accessioned works."),
      columns: [
        "Accession Number",
        "Title",
        "Artist / Maker",
        "Creation Date",
        "Classification",
        "Medium & Materials",
        "Dimensions",
        "Status",
        "Legal Status",
        "Current Location",
        "Inventory Verified",
        "Acquisition Method",
        "Acquisition Date",
        "Credit Line",
      ],
      printColumns: 10,
      sources: [
        source("register", { ...ctx.filters, scope: "accession" }, (a) => {
          value.add(a);
          works++;
          if (a.inventoryVerified) verified++;
          if (a.status === "on_display") displayed++;
          return [
            a.accessionNumber ?? a.objectNumber ?? "",
            a.title,
            a.artistMaker,
            a.creationDate ?? "",
            human(a.classification),
            a.mediumMaterials,
            a.dimensions ?? "",
            human(a.status),
            human(a.legalStatus),
            a.currentLocationName ?? "Unassigned",
            a.inventoryVerified ? "Verified" : "Unverified",
            a.acquisitionMethod ?? "",
            fmtDate(a.acquisitionDate),
            a.creditLine ?? "",
          ];
        }),
      ],
      summary: () => [
        { label: say("Objects Listed"), value: String(works) },
        {
          label: say("Verified"),
          value: String(verified),
        },
        {
          label: say("On Display"),
          value: String(displayed),
        },
        { label: say("Total Appraised Value"), value: value.text() },
      ],
    };
  },
};

export const insurance: Report = {
  id: "insurance",
  icon: Coins,
  get procedure() { return say("Registrar : Valuation"); },
  get title() { return say("Appraisal & Valuation Schedule"); },
  desc: (ctx) =>
    `Confidential appraisal and replacement valuation schedule (denominated per record in ISO 4217 currency), including valuer credentials, renewal due dates, and ${ctx.taxLabel} treatment (distinct from active insurance policy limits).`,
  confidential: true,
  file: "mondoir-cm-appraisal-valuation-schedule",
  counts: (ctx) => [
    {
      label: say("historical appraisals"),
      ledger: "valuations",
      filters: { ...ctx.filters, scope: "accession" },
    },
    {
      label: say("accessioned works"),
      ledger: "register",
      filters: { ...ctx.filters, scope: "accession" },
    },
  ],
  open(ctx) {
    const value = portfolio(ctx);
    const scope = { ...ctx.filters, scope: "accession" };
    let works = 0,
      appraisals = 0;
    return {
      title: say("Appraisal & Valuation Schedule"),
      procedure: "Registrar : Valuation",
      subtitle:
        say("Confidential historical appraisal schedule paired with latest current portfolio value per filtered accessioned work (grouped by currency; never sums repeated appraisals)."),
      amountColumn: 3,
      columns: [
        "Accession Number",
        "Object Title",
        "Valuation Type",
        "Amount",
        "Currency",
        "Valuer",
        "Organisation",
        "Valuation Date",
        "Renewal Due",
        `${ctx.taxLabel} Treatment`,
      ],
      sources: [
        // The schedule and the portfolio value cover exactly the same works.
        source(
          "register",
          scope,
          (a) => {
            value.add(a);
            works++;
          },
          true,
        ),
        source("valuations", scope, (v, target) => {
          appraisals++;
          return [
            v.accessionNumber ?? "",
            v.artworkTitle ?? "",
            human(v.valuationType),
            target === "print"
              ? v.valuationType === "valuation_withdrawn"
                ? "Withdrawn"
                : ctx.money(v.amountAed, v.currency, true)
              : v.amountAed,
            target === "print" ? currencyLabel(v.currency) : (v.currency ?? "").toUpperCase(),
            v.valuerName,
            v.valuerOrganization ?? "",
            fmtDate(v.valuationDate),
            fmtDate(v.renewalDueDate),
            v.vatTreatment ?? "",
          ];
        }),
      ],
      summary: () => [
        {
          label: say("Filtered Historical Appraisals"),
          value: String(appraisals),
        },
        { label: say("Accessioned Works in Scope"), value: String(works) },
        {
          label: say("Current Portfolio Value (Latest per Work)"),
          value: value.text(),
        },
      ],
    };
  },
};

export const inventory: Report = {
  id: "inventory",
  icon: MapPin,
  get procedure() { return say("Registrar : Inventory & Location Control"); },
  get title() { return say("Physical Inventory Audit Sheet"); },
  desc: () => say("Vault-by-vault and gallery-by-gallery shelf check sheet for in-care objects (includes pending disposals until verified handover; flags external loans separately)."),
  confidential: false,
  file: "mondoir-cm-inventory-audit-sheet",
  counts: (ctx) => [
    {
      label: say("in-care objects"),
      ledger: "register",
      filters: { ...ctx.filters, scope: "inventory" },
    },
  ],
  open(ctx) {
    let inside = 0,
      external = 0,
      unassigned = 0,
      verified = 0;
    return {
      title: say("Physical Inventory & Shelf Audit Sheet"),
      procedure: "Registrar : Inventory & Location Control",
      subtitle:
        say("Grouped by current location for physical sighting verification (external loans marked as External Custody)."),
      columns: [
        "Location",
        "Object / Accession No.",
        "Title",
        "Artist / Maker",
        "Status",
        "Condition",
        "System Verified",
        "Physical Sighting Check",
      ],
      sources: [
        // The server lists this scope by location.
        source("register", { ...ctx.filters, scope: "inventory" }, (a) => {
          if (a.status === "on_loan_out") external++;
          else if (a.currentLocationName) inside++;
          else unassigned++;
          if (a.inventoryVerified) verified++;
          return [
            a.status === "on_loan_out"
              ? `${a.currentLocationName ?? "External Borrower"} (External Custody)`
              : (a.currentLocationName ?? "Unassigned (Exception)"),
            a.accessionNumber ?? a.objectNumber ?? `#${a.id}`,
            a.title,
            a.artistMaker,
            a.status === "deaccessioned"
              ? "Deaccessioned: handover pending"
              : human(a.status),
            human(a.conditionGrade),
            a.inventoryVerified ? "Verified" : "Pending",
            a.status === "on_loan_out"
              ? "[  ] External Lender/Borrower Confirmation"
              : "[  ] Present   [  ] Moved   [  ] Missing",
          ];
        }),
      ],
      summary: () => [
        { label: say("Internal to Sight"), value: String(inside) },
        { label: say("External Custody"), value: String(external) },
        { label: say("Unassigned"), value: String(unassigned) },
        { label: say("Previously Verified"), value: String(verified) },
      ],
    };
  },
};
