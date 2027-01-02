import { FileWarning } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction, type ActionField } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { say } from "@/lib/i18n/phrase";
import { fmtDate, today } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const STATUS = () => [["notified", say("Notified")], ["assessing", say("Being assessed")], ["agreed", say("Agreed")], ["settled", say("Settled")], ["declined", say("Declined")], ["withdrawn", say("Withdrawn")]] as const;
const AMOUNTS = (currency: string): ActionField[] => {
  const suffix = currency && ` (${currency})`;
  return [
    { key: "claimedAmount", label: say("Amount claimed") + suffix, type: "money" },
    { key: "excessAmount", label: say("Excess") + suffix, type: "money" },
    { key: "settledAmount", label: say("Amount paid") + suffix, type: "money" },
    { key: "settlementDate", label: say("Date paid"), type: "date", max: today() },
    { key: "documentReference", label: say("Document reference") },
    { key: "notes", label: say("Notes"), type: "textarea" },
  ];
};
const plain = (value: unknown) => String(value).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

export function Claims({ list }: { list: ReturnType<typeof usePages<"insurance-claims">> }) {
  const { operator, formatMoney } = useAppRuntime();
  const may = Boolean(operator?.permissions.canManageLoans);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Insurance claims")} eyebrow={say("Incidents claimed on a policy")} list={list} icon={<FileWarning className="h-6 w-6" />}
        empty={[say("No claims recorded"), say("Claims, the objects they cover and what was paid are recorded here.")]} newLabel={say("Record claim")}
        onNew={may ? () => ask({
          title: say("Record claim"), desc: say("Amounts are in the currency of the policy."), submit: say("Record claim"), path: "/insurance-claims", method: "POST",
          fields: [
            { key: "policyNumber", label: say("Policy number"), required: true },
            { key: "incidentNumber", label: say("Incident number") },
            { key: "notifiedDate", label: say("Insurer told on"), type: "date", required: true, value: today(), max: today() },
            { key: "objectNumbers", label: say("Object numbers"), type: "textarea", required: true, help: say("Separate several with commas.") },
            ...AMOUNTS(""),
          ],
          body: (v) => given(v), done: say("Claim recorded"),
        }) : undefined}
      >
        {list.pageItems.map((row) => {
          const value = (key: string) => (row[key] == null ? "" : String(row[key]));
          const currency = value("currency");
          const closed = ["settled", "declined", "withdrawn"].includes(value("status"));
          const money = (label: string, key: string) => value(key) && `${label}: ${formatMoney(value(key), currency)}`;
          return (
            <RegisterRow key={row.id} status={value("status")} statusLabel={STATUS().find(([key]) => key === value("status"))?.[1]}
              meta={<bdi>{value("claimNumber")} · {value("policyNumber")} · {fmtDate(value("notifiedDate"))}</bdi>}
              title={(row["objectNumbers"] as string[] ?? []).join(", ")}
              detail={[value("incidentNumber"), money(say("Amount claimed"), "claimedAmount"), money(say("Excess"), "excessAmount"), money(say("Amount paid"), "settledAmount"), value("settlementDate") && `${say("Date paid")}: ${fmtDate(value("settlementDate"))}`, value("documentReference"), value("notes")].filter(Boolean).join("\n")}>
              {may && !closed && (
                <Button size="sm" variant="outline" onClick={() => ask({
                  title: say("Update claim"), desc: value("claimNumber"), submit: say("Save"), path: `/insurance-claims/${row.id}`,
                  fields: [
                    { key: "status", label: say("Status"), type: "select", options: STATUS(), value: value("status") },
                    ...AMOUNTS(currency).map((field) => ({ ...field, value: row[field.key] == null ? "" : field.type === "money" ? plain(row[field.key]) : value(field.key) })),
                  ],
                  body: (v) => ({ ...given(v), revision: row["revision"] }), done: say("Claim updated"),
                })}>{say("Update")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
