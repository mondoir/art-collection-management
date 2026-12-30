import { say } from "@/lib/i18n/phrase";
import { FileSpreadsheet } from "lucide-react";
import { Page, PageHeader, Panel, EmptyState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { DemoSamples } from "@/components/demo-server-notice";
import { BatchHistory } from "@/features/imports/history";
import { MappingStep } from "@/features/imports/mapping-step";
import { ResultStep } from "@/features/imports/result-step";
import { SourceStep } from "@/features/imports/source-step";
import { useImport } from "@/features/imports/use-import";
import { useAppRuntime } from "@/lib/settings-context";
import { useLeaveGuard } from "@/lib/use-leave-guard";

function Importer() {
  const { t } = useAppRuntime();
  const flow = useImport();
  useLeaveGuard(Boolean(flow.loaded) || flow.busy === "commit", t("formDiscard"));
  return (
    <div className="space-y-6">
      {flow.pending && flow.busy !== "commit" && (
        <div role="alert" className="space-y-2 rounded border border-destructive/40 p-4 text-sm">
          <p>{say("The result of the last import is not known yet. Do not import the file again until it is.")}</p>
          <Button type="button" variant="outline" className="min-h-11" onClick={() => void flow.recover()} data-testid="button-recover-import">{say("Check what happened")}</Button>
        </div>
      )}
      {/* Nothing can be changed while the file is being read, checked or imported. */}
      <fieldset disabled={flow.busy !== null} className="min-w-0 space-y-6" aria-busy={flow.busy !== null}>
        <DemoSamples />
        <SourceStep flow={flow} />
        {flow.loaded && <MappingStep flow={flow} parsed={flow.loaded.parsed} />}
        {flow.loaded && flow.validation && <ResultStep key={flow.validation.validationToken} flow={flow} parsed={flow.loaded.parsed} validation={flow.validation} />}
      </fieldset>
      <BatchHistory locked={flow.busy !== null} />
    </div>
  );
}

export default function MigrationsPage() {
  const { operator, t } = useAppRuntime();
  const canMigrate = operator?.user.role === "super_admin" || operator?.user.role === "registrar";
  return (
    <Page>
      <PageHeader eyebrow={t("migEyebrow")} title={t("migTitle")} desc={t("migDesc")} />
      {canMigrate ? (
        <Importer />
      ) : (
        <Panel>
          <EmptyState icon={<FileSpreadsheet className="h-6 w-6" />} title={t("migTitle")} body={t("migDesc")} />
        </Panel>
      )}
    </Page>
  );
}
