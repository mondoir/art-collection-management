import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Field, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";
import { AUTHORITY_ROLES, type AuthorityRole } from "../../../../../lib/authority-roles.mjs";
import { addLink, artworkLinks, nameOf, removeLink, roleLabel, type Authority } from "./api";
import { AuthorityPicker } from "./picker";

/** The people, places and terms linked to one object. */
export function ArtworkAuthorities({ artworkId }: { artworkId: number }) {
  const can = useAppRuntime().operator?.permissions.canMutateCatalogue;
  const [role, setRole] = useState<AuthorityRole>("maker");
  const [record, setRecord] = useState<Authority | null>(null);
  const client = useQueryClient();
  const links = useQuery({ queryKey: ["authorities", "artwork", artworkId], queryFn: () => artworkLinks(artworkId) });
  const changed = () => client.invalidateQueries({ queryKey: ["authorities"] });
  const add = useMutation({ mutationFn: () => addLink(artworkId, record!.id, role), onSuccess: async () => { setRecord(null); await changed(); } });
  const remove = useMutation({ mutationFn: (id: number) => removeLink(artworkId, id), onSuccess: changed });
  const failed = links.error ?? add.error ?? remove.error;
  return (
    <Panel title={say("Names and terms")}>
      <div className="space-y-3 p-5 text-sm">
        <ul className="divide-y divide-border">
          {links.data?.map((link) => (
            <li key={link.id} className="flex flex-wrap items-center justify-between gap-2 py-2" data-testid={`row-link-${link.id}`}>
              <span className="min-w-0 break-words"><span className="eyebrow me-2">{roleLabel(link.role)}</span><Link href={`/authorities/${link.record.id}`} className="underline">{nameOf(link.record)}</Link></span>
              {can && <Button variant="outline" size="sm" className="min-h-11" disabled={remove.isPending} onClick={() => remove.mutate(link.id)}>{say("Remove link")}</Button>}
            </li>
          ))}
          {links.data && !links.data.length && <li className="text-muted-foreground">{say("Nothing is linked yet.")}</li>}
        </ul>
        {can && (
          <div className="grid gap-3 border-t border-border pt-3 sm:grid-cols-2">
            <Field label={say("Role")}>
              <select className="inp min-h-11" value={role} onChange={(e) => { setRole(e.target.value as AuthorityRole); setRecord(null); }} data-testid="select-link-role">
                {(Object.keys(AUTHORITY_ROLES) as AuthorityRole[]).map((r) => <option key={r} value={r}>{roleLabel(r)}</option>)}
              </select>
            </Field>
            <div className="space-y-2">
              <AuthorityPicker label={say("Search by name")} kinds={AUTHORITY_ROLES[role]} value={record} onChange={setRecord} />
              <Button className="min-h-11" disabled={!record || add.isPending} onClick={() => add.mutate()} data-testid="button-add-link">{say("Add link")}</Button>
            </div>
          </div>
        )}
        {failed ? <p role="alert" className="text-destructive">{errMsg(failed)}</p> : null}
      </div>
    </Panel>
  );
}
