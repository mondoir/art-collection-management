import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import type { AuthorityKind } from "../../../../../lib/authority-roles.mjs";
import { gettyLookup, lookupSettings, setLookup } from "./api";

const KEY = ["authorities", "lookup-setting"];

/** The administrator's switch. Off until someone decides names may be sent out. */
export function LookupSwitch() {
  const admin = useAppRuntime().operator?.permissions.canManageSettings;
  const client = useQueryClient();
  const settings = useQuery({ queryKey: KEY, queryFn: lookupSettings, enabled: !!admin });
  const change = useMutation({
    mutationFn: (on: boolean) => setLookup(on, settings.data!.revision),
    // Waited for, so the box never flicks back while the new revision is read.
    onSettled: () => client.invalidateQueries({ queryKey: KEY }),
  });
  if (!admin || !settings.data) return null;
  return (
    <Panel title={say("Getty lookup")}>
      <div className="space-y-2 p-5 text-sm">
        <label className="flex min-h-11 items-center gap-3">
          <input type="checkbox" checked={change.isPending ? change.variables : settings.data.vocabularyLookup} disabled={change.isPending} onChange={(e) => change.mutate(e.target.checked)} data-testid="checkbox-getty" />
          {say("Allow looking names up in the Getty vocabularies")}
        </label>
        <p className="text-muted-foreground">{say("Off by default. When on, the name being looked up is sent over the internet to the Getty Research Institute. Nothing else is sent.")}</p>
        {change.error ? <p role="alert" className="text-destructive">{errMsg(change.error)}</p> : null}
      </div>
    </Panel>
  );
}

/** Offers matching Getty addresses. The person picks one, or none. */
export function GettySearch({ kind, name, onPick }: { kind: AuthorityKind; name: string; onPick: (uri: string) => void }) {
  // Roles that cannot read settings still learn from the answer whether the lookup is on.
  const settings = useQuery({ queryKey: KEY, queryFn: lookupSettings });
  const search = useMutation({ mutationFn: () => gettyLookup(kind, name.trim()) });
  if (!settings.data?.vocabularyLookup) return null;
  return (
    <div className="space-y-2">
      <Button type="button" variant="outline" className="min-h-11" disabled={name.trim().length < 2 || search.isPending} onClick={() => search.mutate()} data-testid="button-getty">{say("Look up in Getty")}</Button>
      {search.data && (
        <ul className="divide-y divide-border rounded border border-border">
          {search.data.map((match) => (
            <li key={match.uri}><button type="button" className="min-h-11 w-full break-words px-3 py-2 text-start" onClick={() => { onPick(match.uri); search.reset(); }}><bdi>{match.name}</bdi> <span className="text-xs text-muted-foreground" dir="ltr">{match.uri.split("vocab.getty.edu/")[1]}</span></button></li>
          ))}
          {!search.data.length && <li className="px-3 py-2 text-muted-foreground">{say("No matching records")}</li>}
        </ul>
      )}
      {search.error ? <p role="alert" className="text-destructive">{errMsg(search.error)}</p> : null}
    </div>
  );
}
