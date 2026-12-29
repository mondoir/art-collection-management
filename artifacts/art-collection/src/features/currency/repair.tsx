import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useGetCurrencyReview,
  repairCurrency,
} from "@workspace/api-client-react";
import { ALL_CURRENCIES } from "@/lib/geo-data";
import { errMsg } from "@/lib/format";
import { Button } from "@/components/ui/button";
export function CurrencyRepair() {
  const [active, setActive] = useState(false);
  const [notice, setNotice] = useState("");
  return (
    <section className="mt-6 space-y-3 border-t pt-5">
      <h3 className="font-medium">{say("Correct the base currency")}</h3>
      <p className="text-sm">{say("For incorrect installation settings only. This does not convert amounts or change the currency of existing records.")}</p>
      {notice && <p role="status">{notice}</p>}
      {active ? (
        <Review
          onClose={(message) => {
            setActive(false);
            setNotice(message);
          }}
        />
      ) : (
        <Button
          type="button"
          className="min-h-11"
          variant="outline"
          onClick={() => {
            setNotice("");
            setActive(true);
          }}
        >{say("Review stored currencies")}</Button>
      )}
    </section>
  );
}
function Review({ onClose }: { onClose: (message: string) => void }) {
  const client = useQueryClient();
  const query = useGetCurrencyReview({
    query: { retry: false, gcTime: 0, refetchOnWindowFocus: false },
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { data } = query;
  const cancel = (
    <Button
      type="button"
      className="min-h-11"
      variant="outline"
      disabled={busy}
      onClick={() => onClose("")}
    >{say("Cancel")}</Button>
  );
  if (query.isLoading) return <p role="status">{say("Counting records...")}</p>;
  if (query.isError || !data)
    return (
      <div role="alert">{say("Could not load the review.")}{" "}
        <Button type="button" onClick={() => query.refetch()}>{say("Retry")}</Button>
        {cancel}
      </div>
    );
  return (
    <form
      key={data.revision}
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        const form = e.currentTarget;
        const values = new FormData(form);
        const field = (key: string) => String(values.get(key) ?? "");
        setBusy(true);
        setError("");
        try {
          const result = await repairCurrency({
            revision: data.revision,
            code: field("code"),
            currentPassword: field("currentPassword"),
            reason: field("reason").trim(),
            preserveRecords: values.has("preserveRecords"),
          });
          await client.invalidateQueries();
          onClose(
            say("Base currency corrected to {current}. Existing records are unchanged.", { current: result.current }),
          );
        } catch (e) {
          setError(errMsg(e));
          const password = form.elements.namedItem("currentPassword");
          if (password instanceof HTMLInputElement) password.value = "";
          await query.refetch();
        } finally {
          setBusy(false);
        }
      }}
    >
      <p>{say("Current base:")}{" "}<strong>{data.current || say("Not configured")}</strong>
      </p>
      {data.breakdown.length ? (
        <div className="max-h-60 overflow-auto" tabIndex={0}>
          <table className="w-full text-start text-sm">
            <caption>{say("Stored records, including archived records")}</caption>
            <thead>
              <tr>
                <th>{say("Category")}</th>
                <th>{say("Currency")}</th>
                <th>{say("Records")}</th>
              </tr>
            </thead>
            <tbody>
              {data.breakdown.map((row) => (
                <tr key={`${row.category}:${row.code}`} className="text-center">
                  <td>{row.category}</td>
                  <td>{row.code || say("Missing")}</td>
                  <td>{row.records}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>{say("No monetary records.")}</p>
      )}
      <label className="block">{say("Correct base currency")}<select className="inp min-h-11" name="code" required defaultValue="">
          <option value="">{say("Select currency")}</option>
          {ALL_CURRENCIES.filter((c) => c.code !== data.current).map((c) => (
            <option key={c.code} value={c.code}>
              {c.code} {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="block">{say("Reason for correction (recorded in the audit log)")}<textarea
          className="inp min-h-20"
          name="reason"
          required
          minLength={10}
          maxLength={500}
        />
      </label>
      <label className="block">{say("Current administrator password")}<input
          className="inp min-h-11"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
        />
      </label>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" name="preserveRecords" required />{say("I reviewed the stored currencies. Only the base setting will change.")}</label>
      {error && <p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        {cancel}
        <Button className="min-h-11" disabled={busy || query.isFetching}>
          {busy ? say("Saving...") : say("Confirm correction")}
        </Button>
      </div>
    </form>
  );
}
