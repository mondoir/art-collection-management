import { say } from "@/lib/i18n/phrase";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction, type ActionField } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { fmtDate, today } from "@/lib/format";
import { ALL_CURRENCIES } from "@/lib/geo-data";
import { safeHref } from "@/lib/safe-url";
import { useAppRuntime } from "@/lib/settings-context";

// Read when drawn, so it follows the language.
const COVER = () => [["all_risks", say("All risks")], ["government_indemnity", say("Government indemnity")], ["transit", say("Transit")], ["named_perils", say("Named perils")]] as const;
const coverName = (value: unknown) => COVER().find(([key]) => key === value)?.[1] ?? String(value);
interface Earlier extends Record<string, unknown> {
  kind: "renewal" | "correction";
  reason: string | null;
  replacedBy: string;
  amendments?: Amendment[];
  before?: Record<string, unknown>;
  startDate: string;
  endDate: string;
  coverageType: string;
  coverageAmount: string;
  currency: string;
}

interface Amendment {
  before: Record<string, unknown>;
  reason: string;
  replacedBy: string;
}

/** An amount without the trailing zeros of its storage. */
const plain = (value: string) => value.replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, "");

/** What a correction replaced, in the words of the form. */
function recordedBefore(before: Record<string, unknown>) {
  const labels = new Map<string, string>([...detailFields({}), ...dateFields("", ""), ...termFields("", {})].map((field) => [field.key, field.label]));
  return Object.entries(before).map(([key, old]) => `${labels.get(key) ?? key}: ${key === "coverageType" ? coverName(old) : old == null ? say("nothing") : key.endsWith("Amount") ? plain(String(old)) : String(old)}`).join(" · ");
}
const detailFields = (p: Record<string, unknown>): ActionField[] => [
  { key: "policyNumber", label: say("Policy number"), required: true, value: String(p["policyNumber"] ?? "") },
  { key: "insurerName", label: say("Insurer"), required: true, value: String(p["insurerName"] ?? "") },
  { key: "insuredParty", label: say("Insured party"), required: true, value: String(p["insuredParty"] ?? "") },
];
const dateFields = (start: string, end: string): ActionField[] => [
  { key: "startDate", label: say("Start date"), type: "date", required: true, value: start },
  { key: "endDate", label: say("Expiry date"), type: "date", required: true, value: end },
];
/** A correction of the current record (period null) or of an ended period. */
const correction = (revision: number, period: number | null) => ({ reason, confirmSameAmounts, ...changes }: Record<string, string>) => ({ revision, period, reason, confirmSameAmounts: confirmSameAmounts === "yes", changes });
const reasonField = (): ActionField => ({ key: "reason", label: say("Reason for the correction"), required: true });

/** What is wrong with a recorded history, so that it can be put right. */
const problemText = (problem: string) =>
  problem === "order" ? say("The recorded periods are out of order, so no cover is shown for any date. Correct the start dates.")
    : problem === "precision" ? say("A recorded amount has more decimal places than its currency allows. Correct it.")
    : problem === "zero" ? say("A recorded cover amount is zero. Correct it.")
    : say("The recorded history of this policy cannot be read. It was left unchanged. Recover it from a backup or ask for support.");

/** The terms of a period, filled in from what is recorded when there is something. */
function termFields(currency: string, current?: Record<string, unknown>): ActionField[] {
  const value = (key: string) => (current?.[key] == null ? "" : String(current[key]));
  const amount = (key: string) => plain(value(key));
  const chosen = value("currency") || currency;
  const codes = [chosen, ...ALL_CURRENCIES.map((c) => c.code).filter((code) => code !== chosen)].filter(Boolean);
  return [
    { key: "coverageType", label: say("Type of cover"), type: "select", options: current ? [...COVER()].sort(([a]) => (a === current["coverageType"] ? -1 : 1)) : COVER(), value: value("coverageType") || "all_risks" },
    { key: "currency", label: say("Currency"), type: "select", options: codes.map((code) => [code, code] as const), value: chosen },
    { key: "coverageAmount", label: say("Cover amount"), type: "money", required: true, value: amount("coverageAmount") },
    { key: "deductibleAmount", label: say("Deductible"), type: "money", value: amount("deductibleAmount") },
    ...(current ? [{ key: "confirmSameAmounts", label: say("If the currency changes"), type: "select" as const, options: [["", say("The amounts are entered in the new currency")], ["yes", say("The same figures apply in the new currency")]] as const }] : []),
    { key: "territory", label: say("Territory covered"), value: value("territory") },
    { key: "documentUrl", label: say("Policy document link"), value: value("documentUrl"), help: say("An https link to the signed policy or certificate.") },
    { key: "exclusions", label: say("Exclusions"), type: "textarea", value: value("exclusions") },
  ];
}

export function InsurancePanel({ list }: { list: ReturnType<typeof usePages<"insurance-policies">> }) {
  const { operator, settings, formatMoney } = useAppRuntime();
  const role = operator?.user.role === "registrar" || operator?.user.role === "super_admin";
  const currency = settings?.currencyCode ?? "";
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Insurance and indemnity policies")} eyebrow={say("Cover, deductibles and expiry")} list={list} icon={<ShieldCheck className="h-6 w-6" />}
        empty={[say("No insurance policies"), say("Register fine art policies, indemnities and transit certificates.")]} newLabel={say("New policy")}
        onNew={role ? () => ask({
          title: say("Register a policy"), desc: say("Copy the terms from the policy document."), submit: say("Register policy"), path: "/insurance-policies", method: "POST",
          fields: [
            ...detailFields({}),
            ...dateFields("", ""),
            ...termFields(currency),
          ],
          body: given, done: say("Policy registered"),
        }) : undefined}
      >
        {list.pageItems.map((p) => {
          const id = String(p.id), number = String(p.policyNumber), status = String(p.status), start = String(p.startDate), end = String(p.endDate), path = `/insurance-policies/${id}`;
          const revision = Number(p.revision), money = String(p.currency ?? "");
          const current = status === "active" || status === "renewed";
          const earlier = (p.earlierTerms ?? []) as Earlier[];
          const link = safeHref(p.documentUrl as string | null);
          const inForce = p.inForce as (Earlier | null | undefined);
          const problems = (p.historyProblems ?? []) as string[];
          const unreadable = problems.includes("unreadable");
          // An unreadable history is never written over, so nothing is offered for it.
          const may = role && !unreadable;
          const later = current && start > today() && !unreadable && !problems.includes("order");
          return (
            <RegisterRow key={id} status={current && end < today() ? "expired" : status} statusLabel={current && end < today() ? say("Past expiry date") : undefined}
              meta={<bdi>{say("{number} · {start} to {end} ·", { number: number, start: fmtDate(start), end: fmtDate(end) })}{" "}{coverName(p.coverageType)}</bdi>}
              title={<>{String(p.insurerName)} ({String(p.insuredParty)}) · <bdi className="font-mono">{formatMoney(String(p.coverageAmount ?? ""), money)}</bdi></>}
              detail={
                <>
                  {problems.map((problem) => <span key={problem} role="alert" className="block font-medium text-destructive">{problemText(problem)}</span>)}
                  {later && <span className="block font-medium">{inForce ? say("In force until then: {amount}, to {endDate}", { amount: formatMoney(inForce.coverageAmount, inForce.currency), endDate: inForce.endDate }) : say("No cover until {startDate}", { startDate: start })}</span>}
                  {p.deductibleAmount != null && <span className="block">{say("Deductible:")}{" "}<bdi>{formatMoney(String(p.deductibleAmount), money)}</bdi></span>}
                  {p.territory ? <span className="block">{say("Territory:")}{" "}{String(p.territory)}</span> : null}
                  {p.exclusions ? <span className="block">{say("Exclusions:")}{" "}{String(p.exclusions)}</span> : null}
                  {link && <a className="block text-primary underline" href={link} target="_blank" rel="noreferrer">{say("Policy document")}</a>}
                  {earlier.length > 0 && (
                    <details>
                      <summary className="min-h-11 cursor-pointer py-3">{say("Earlier terms ({length})", { length: earlier.length })}</summary>
                      <ul className="space-y-1">
                        {earlier.map((e, i) => (
                          <li key={i}>
                            <bdi>{say("{startDate} to {endDate}", { startDate: fmtDate(e.startDate), endDate: fmtDate(e.endDate) })}</bdi> · {coverName(e.coverageType)} · <bdi>{formatMoney(e.coverageAmount, e.currency)}</bdi> ·{" "}
                            {e.kind === "renewal" ? say("Replaced by a renewal, recorded by {replacedBy}", { replacedBy: e.replacedBy }) : say("Corrected by {replacedBy}: {reason}", { replacedBy: e.replacedBy, reason: e.reason })}
                            {e.before && Object.keys(e.before).length > 0 && <span className="block">{say("Recorded before: {values}", { values: recordedBefore(e.before) })}</span>}
                            {e.amendments?.map((made, n) => (
                              <span key={n} className="block">
                                {say("Corrected by {replacedBy}: {reason}", { replacedBy: made.replacedBy, reason: made.reason })}{" "}
                                {say("Recorded before: {values}", { values: recordedBefore(made.before) })}
                              </span>
                            ))}
                            {may && e.kind === "renewal" && (
                              <Button size="sm" variant="ghost" className="min-h-11" data-testid={`button-correct-period-${id}-${i}`} onClick={() => ask({
                                title: say("Correct {number}, {startDate} to {endDate}", { number: number, startDate: e.startDate, endDate: e.endDate }), desc: say("For a mistake in what was entered. The earlier entry stays on record."), submit: say("Record correction"), path: `${path}/amendments`, method: "POST",
                                fields: [...dateFields(e.startDate, e.endDate), ...termFields(currency, e), reasonField()],
                                body: correction(revision, i), done: say("Correction recorded"),
                              })}>{say("Correct this period")}</Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </>
              }>
              {may && status !== "cancelled" && (
                <Button size="sm" variant="outline" className="min-h-11" onClick={() => ask({
                  title: say("Renew {number}", { number: number }), desc: say("Enter the terms of the new period. The current period stays on record."), submit: say("Record renewal"), path,
                  fields: [
                    { key: "startDate", label: say("New period starts"), type: "date", help: say("Leave empty for the day after the current expiry.") },
                    { key: "endDate", label: say("New expiry date"), type: "date", required: true, min: end },
                    { key: "reason", label: say("Reason for an early renewal"), help: say("Needed only when the new period starts before the current one ends.") },
                    ...termFields(currency, p),
                  ],
                  body: (v) => ({ ...v, startDate: v.startDate || undefined, status: "renewed", revision }), done: say("Renewal recorded"),
                })}>{say("Renew")}</Button>
              )}
              {may && (
                <Button size="sm" variant="ghost" className="min-h-11" data-testid={`button-correct-${id}`} onClick={() => ask({
                  title: say("Correct {number}", { number: number }), desc: say("For a mistake in what was entered. The earlier entry stays on record."), submit: say("Record correction"), path: `${path}/amendments`, method: "POST",
                  fields: [...detailFields(p), ...dateFields(start, end), ...termFields(currency, p), reasonField()],
                  body: correction(revision, null), done: say("Correction recorded"),
                })}>{say("Correct")}</Button>
              )}
              {may && current && (
                <Button size="sm" variant="ghost" className="min-h-11" onClick={() => ask({ title: say("Mark {number} expired", { number: number }), desc: say("The policy no longer gives cover."), submit: say("Mark expired"), path, body: () => ({ status: "expired", revision }), done: say("Policy marked expired") })}>{say("Expire")}</Button>
              )}
              {may && status !== "cancelled" && (
                <Button size="sm" variant="ghost" className="min-h-11" onClick={() => ask({ title: say("Cancel {number}", { number: number }), desc: say("A cancelled policy cannot be changed or renewed afterwards."), submit: say("Cancel policy"), path, body: () => ({ status: "cancelled", revision }), done: say("Policy cancelled") })}>{say("Cancel policy")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
