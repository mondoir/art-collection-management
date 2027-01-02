import { Truck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction, type ActionField } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { say } from "@/lib/i18n/phrase";
import { fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const FIELDS = (): ActionField[] => [
  { key: "carrier", label: say("Carrier"), required: true },
  { key: "courierName", label: say("Courier") },
  { key: "fromPlace", label: say("From") },
  { key: "toPlace", label: say("To") },
  { key: "waybill", label: say("Waybill") },
  { key: "customsReference", label: say("Customs reference") },
  { key: "dispatchDate", label: say("Date dispatched"), type: "date" },
  { key: "arrivalDate", label: say("Date arrived"), type: "date" },
  { key: "crates", label: say("Crates and packing list"), type: "textarea" },
  { key: "packingCondition", label: say("Condition at packing"), type: "textarea" },
  { key: "unpackingCondition", label: say("Condition at unpacking"), type: "textarea" },
  { key: "notes", label: say("Notes"), type: "textarea" },
];
const STATUS = (): Record<string, string> => ({ planned: say("Planned"), in_transit: say("In transit"), arrived: say("Arrived"), cancelled: say("Cancelled") });

export function Shipments({ list }: { list: ReturnType<typeof usePages<"shipments">> }) {
  const may = Boolean(useAppRuntime().operator?.permissions.canManageLoans);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Shipments")} eyebrow={say("How loans and exits travel")} list={list} icon={<Truck className="h-6 w-6" />}
        empty={[say("No shipments recorded"), say("Carrier, crates, papers and condition for each journey are recorded here.")]} newLabel={say("Record shipment")}
        onNew={may ? () => ask({
          title: say("Record shipment"), desc: say("Name the loan or exit this journey belongs to."), submit: say("Record shipment"), path: "/shipments", method: "POST",
          fields: [{ key: "reference", label: say("Loan or exit number"), required: true }, ...FIELDS()],
          body: (v) => given(v), done: say("Shipment recorded"),
        }) : undefined}
      >
        {list.pageItems.map((row) => {
          const value = (key: string) => (row[key] == null ? "" : String(row[key]));
          const line = (label: string, key: string) => value(key) && `${label}: ${key.endsWith("Date") ? fmtDate(value(key)) : value(key)}`;
          return (
            <RegisterRow key={row.id} status={value("status")} statusLabel={STATUS()[value("status")]} meta={<bdi>{value("reference")}</bdi>} title={value("carrier")}
              detail={FIELDS().slice(1).map((field) => line(field.label, field.key)).filter(Boolean).join("\n")}>
              {may && value("status") !== "cancelled" && (
                <Button size="sm" variant="outline" onClick={() => ask({
                  title: say("Update shipment"), desc: value("reference"), submit: say("Save"), path: `/shipments/${row.id}`,
                  fields: FIELDS().map((field) => ({ ...field, value: value(field.key) })),
                  body: (v) => ({ ...given(v), revision: row["revision"] }), done: say("Shipment updated"),
                })}>{say("Update")}</Button>
              )}
              {may && (value("status") === "planned" || value("status") === "in_transit") && (
                <Button size="sm" variant="outline" onClick={() => ask({
                  title: say("Cancel shipment"), desc: say("A cancelled shipment stays on record and cannot be changed."), submit: say("Cancel shipment"), path: `/shipments/${row.id}`,
                  body: () => ({ cancel: true, revision: row["revision"] }), done: say("Shipment cancelled"),
                })}>{say("Cancel shipment")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
