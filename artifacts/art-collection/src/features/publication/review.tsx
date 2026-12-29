import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  useDecidePublication,
  useGetPublicationReview,
  getListArtworksQueryKey,
  getGetDashboardSummaryQueryKey,
  type PublicationDecision,
} from "@workspace/api-client-react";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/kit";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import type { TranslationKey } from "@/lib/i18n";

type Props = { id: number; title: string; published: boolean };
const outcomes = {
  recorded: "rightsRecorded",
  approved: "rightsApproved",
  revoked: "clearRevoked",
  invalidated: "rightsInvalidated",
  withdrawn: "rightsWithdrawn",
} as const;
const reasons: Record<string, TranslationKey> = {
  record_changed: "rightsRecordChanged",
  unpublished: "rightsUnpublished",
  image_replaced: "rightsImageReplaced",
  returned: "rightsReturned",
  archived: "rightsArchived",
  deaccessioned: "rightsDeaccessioned",
  recovery: "rightsRecovery",
};
export function PublicationReviewButton({ id, title, published }: Props) {
  const { t } = useAppRuntime();
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          variant={published ? "default" : "outline"}
          className="min-h-11"
          data-testid={`button-toggle-publish-${id}`}
        >
          {published ? t("pubPublished") : t("clearReview")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogTitle>{t("clearReview")}</DialogTitle>
        <DialogDescription>{title}</DialogDescription>
        {open && <Review id={id} close={() => setOpen(false)} />}
      </DialogContent>
    </Dialog>
  );
}
function Review({ id, close }: { id: number; close: () => void }) {
  const { t } = useAppRuntime();
  const qc = useQueryClient();
  const query = useGetPublicationReview(id, {
    query: { refetchOnWindowFocus: false, retry: false },
  });
  const decision = useDecidePublication({
    mutation: {
      onSuccess: async (data) => {
        qc.setQueryData(query.queryKey, data);
        await Promise.all([
          qc.invalidateQueries({ queryKey: getListArtworksQueryKey() }),
          qc.invalidateQueries({ queryKey: getGetDashboardSummaryQueryKey() }),
        ]);
        close();
      },
    },
  });
  if (query.isError)
    return (
      <div role="alert">
        {errMsg(query.error)}{" "}
        <Button onClick={() => query.refetch()}>{t("clearRefresh")}</Button>
      </div>
    );
  if (!query.data || query.isFetching)
    return <p role="status">{t("clearLoading")}</p>;
  const d = query.data;
  const submit = (data: Omit<PublicationDecision, "revision">) =>
    decision.mutate({ id, data: { ...data, revision: d.revision } });
  return (
    <form
      key={d.revision}
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const value = (key: string) => String(form.get(key) ?? "").trim();
        submit({
          action: "approve",
          holder: value("holder"),
          evidence: value("evidence"),
          begins: value("begins"),
          expires: value("expires"),
          channel:
            value("channel") === "catalogue_and_image"
              ? "catalogue_and_image"
              : "catalogue",
          purpose: "public_display",
          attested: form.has("attested"),
        });
      }}
    >
      <div className="rounded border p-3 text-sm space-y-1 break-words">
        <strong>
          {d.published
            ? t("pubPublished")
            : d.status === "revoked"
              ? t("clearRevoked")
              : t("clearPending")}
        </strong>
        <p>{d.statement || t("clearMissing")}</p>
        {d.reviewer && (
          <p>
            {t("rightsReviewer")}: {d.reviewer} · {d.reviewedAt?.slice(0, 10)}
          </p>
        )}
      </div>
      <Field label={t("clearHolder")}>
        <input
          className="inp min-h-11"
          name="holder"
          defaultValue={d.holder}
          required
          maxLength={200}
        />
      </Field>
      <Field label={t("clearProof")}>
        <input
          className="inp min-h-11"
          name="evidence"
          defaultValue={d.evidence}
          required
          minLength={5}
          maxLength={500}
        />
      </Field>
      <Field label={t("clearScope")}>
        <select
          className="inp min-h-11"
          name="channel"
          defaultValue={d.hasImage ? d.channel : "catalogue"}
        >
          <option value="catalogue">{t("clearMetadata")}</option>
          <option value="catalogue_and_image" disabled={!d.hasImage}>
            {t("clearImage")}
          </option>
        </select>
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t("clearFrom")}>
          <input
            type="date"
            name="begins"
            className="inp min-h-11"
            required
            defaultValue={d.begins}
          />
        </Field>
        <Field label={t("clearUntil")}>
          <input
            type="date"
            name="expires"
            className="inp min-h-11"
            required
            defaultValue={d.expires}
          />
        </Field>
      </div>
      <label className="flex gap-2 text-sm items-center min-h-11">
        <input name="attested" type="checkbox" required />
        {t("clearConfirm")}
      </label>
      {decision.error && (
        <div role="alert">
          {errMsg(decision.error)}{" "}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              decision.reset();
              void query.refetch();
            }}
          >
            {t("clearRefresh")}
          </Button>
        </div>
      )}
      <div className="flex flex-wrap justify-end gap-3">
        {d.reviewedAt && d.status !== "revoked" && (
          <Button
            type="button"
            variant="destructive"
            className="min-h-11"
            disabled={decision.isPending}
            onClick={() => submit({ action: "revoke" })}
          >
            {t("clearRevoke")}
          </Button>
        )}
        <Button
          type="submit"
          className="min-h-11"
          disabled={!d.statement.trim() || decision.isPending}
        >
          {t("clearApprove")}
        </Button>
      </div>
      {d.history.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer min-h-11 content-center font-medium">
            {t("rightsHistory")}
          </summary>
          <ol className="divide-y rounded border" data-testid="rights-history">
            {d.history.map((past) => (
              <li key={past.id} className="space-y-1 p-3 break-words">
                <p>
                  <strong>{t(outcomes[past.decision])}</strong>{" "}
                  <span dir="ltr">{past.createdAt.slice(0, 10)}</span> ·{" "}
                  {past.actorKind === "user"
                    ? `${t("rightsBy")}: ${past.actor}`
                    : past.actorKind === "system"
                      ? t("rightsSystem")
                      : past.actorKind === "disputed"
                        ? t("rightsDisputed")
                        : t("rightsUnknown")}
                </p>
                {past.claims && past.actorKind !== "disputed" && (
                  <p className="text-muted-foreground">
                    {t("rightsNamedLater")}
                  </p>
                )}
                {past.claims && past.actorKind === "disputed" && (
                  <ul className="list-disc ps-5">
                    {past.claims.map((claim, i) => (
                      <li key={i}>
                        {claim.actor ?? t("rightsSystem")}
                        {claim.reason &&
                          reasons[claim.reason] &&
                          ` · ${t(reasons[claim.reason])}`}
                      </li>
                    ))}
                  </ul>
                )}
                {past.reason && reasons[past.reason] && (
                  <p>{t(reasons[past.reason])}</p>
                )}
                <p>
                  {t("rightsReviewer")}: {past.reviewer}
                </p>
                <p>
                  {past.holder} · {past.evidence} ·{" "}
                  <span dir="ltr">
                    {past.begins} / {past.expires}
                  </span>
                </p>
                {past.imported && (
                  <p className="text-muted-foreground">
                    {t("historyImported")}
                  </p>
                )}
              </li>
            ))}
          </ol>
        </details>
      )}
    </form>
  );
}
