import { DemoStandardsNote, ServerOnly } from "@/components/demo-server-notice";
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download } from "lucide-react";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { apiJson } from "@/components/system-ops/types";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

type Settings = { harvestEnabled: boolean; harvestEmail: string | null; publicBaseUrl: string | null; revision: number };
const FORMATS = [["lido", "LIDO 1.1"], ["edm", "EDM"], ["vra", "VRA Core 4"], ["crm", "CIDOC CRM"]] as const;
const api = (import.meta.env.BASE_URL || "/").replace(/\/$/, "") + "/api";

function Harvesting({ settings }: { settings: Settings }) {
  const [email, setEmail] = useState(settings.harvestEmail ?? "");
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (on: boolean) => apiJson("/settings", { method: "PATCH", body: JSON.stringify({ harvestEnabled: on, harvestEmail: email, revision: settings.revision }) }),
    onSettled: () => client.invalidateQueries(),
  });
  return (
    <div className="space-y-3 border-t border-border pt-3">
      <p className="text-muted-foreground">{say("Off by default. When on, anyone can read your published records and their approved pictures at the address below, without a key. Europeana partners and other aggregators collect them this way.")}</p>
      {!settings.publicBaseUrl && <p>{say("First set the public address of this collection in Settings.")}</p>}
      <Field label={say("Contact email shown to harvesters")}>
        <input type="email" dir="ltr" className="inp min-h-11 max-w-md" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} data-testid="input-harvest-email" />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        {settings.harvestEnabled ? (
          <>
            <Button variant="outline" className="min-h-11" disabled={save.isPending} onClick={() => save.mutate(true)}>{say("Save")}</Button>
            <Button variant="outline" className="min-h-11" disabled={save.isPending} onClick={() => save.mutate(false)} data-testid="button-harvest-off">{say("Turn harvesting off")}</Button>
          </>
        ) : (
          <Button className="min-h-11" disabled={save.isPending || !settings.publicBaseUrl || !email.trim()} onClick={() => save.mutate(true)} data-testid="button-harvest-on">{say("Turn harvesting on")}</Button>
        )}
      </div>
      {settings.harvestEnabled && settings.publicBaseUrl && (
        <p><span className="eyebrow me-2">{say("OAI-PMH address")}</span><bdi dir="ltr" className="break-all font-mono" data-testid="text-oai-address">{settings.publicBaseUrl.replace(/\/+$/, "")}/api/oai</bdi></p>
      )}
      {save.error ? <p role="alert" className="text-destructive">{errMsg(save.error)}</p> : null}
    </div>
  );
}

/** Published records in museum formats, and the address aggregators harvest. */
export function StandardExports() {
  const admin = useAppRuntime().operator?.permissions.canManageSettings;
  const settings = useQuery({ queryKey: ["settings", "harvest"], queryFn: () => apiJson<Settings>("/settings") });
  return (
    <Panel title={say("Museum formats and harvesting")}>
      <div className="space-y-3 p-5 text-sm">
        <p className="text-muted-foreground">{say("These files hold published records only. EDM files also need harvesting on, an approved picture and a rights statement.")}</p>
        <div className="flex flex-wrap gap-2">
          {FORMATS.map(([format, name]) =>
            format === "edm" && !settings.data?.harvestEnabled ? (
              <Button key={format} variant="outline" className="min-h-11" disabled data-testid="export-edm"><Download aria-hidden="true" className="size-4" /><bdi>{name}</bdi></Button>
            ) : (
              <Button asChild key={format} variant="outline" className="min-h-11">
                <a href={`${api}/exports/standards?format=${format}`} data-testid={`export-${format}`}><Download aria-hidden="true" className="size-4" /><bdi>{name}</bdi></a>
              </Button>
            ),
          )}
        </div>
        <DemoStandardsNote />
        {admin && settings.data && <ServerOnly><Harvesting key={settings.data.revision} settings={settings.data} /></ServerOnly>}
      </div>
    </Panel>
  );
}
