import { fmtDate } from "@/lib/format";
import { say } from "@/lib/i18n/phrase";
import { Link } from "wouter";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { given, useAction } from "@/features/actions/action-dialog";
import { RegisterPanel, RegisterRow } from "@/features/actions/register-panel";
import type { usePages } from "@/features/paging/use-pages";
import { useAppRuntime } from "@/lib/settings-context";

export function Reproductions({ list }: { list: ReturnType<typeof usePages<"reproductions">> }) {
  const { operator } = useAppRuntime();
  const may = Boolean(operator?.permissions.canMutateCatalogue);
  const { ask, dialog } = useAction();
  return (
    <>
      <RegisterPanel
        title={say("Reproduction masters and rights")} eyebrow={say("Master files, photographer and permitted use")} list={list} icon={<Camera className="h-6 w-6" />}
        empty={[say("No reproduction masters"), say("Track master files, credits and permitted reuse.")]} newLabel={say("Register master")}
        onNew={may ? () => ask({
          title: say("Register a master file"), desc: say("The file itself stays where you keep it."), submit: say("Register"), path: "/reproductions", method: "POST",
          fields: [
            { key: "artworkId", label: say("Object"), type: "artwork", required: true },
            { key: "masterFilename", label: say("Master file name"), required: true },
            { key: "creatorPhotographer", label: say("Photographer"), required: true },
            { key: "rightsOwner", label: say("Rights owner"), required: true },
          ],
          body: (v) => given({ ...v, artworkId: Number(v.artworkId) }), done: say("Master registered"),
        }) : undefined}
      >
        {list.pageItems.map((r) => {
          const id = String(r.id), number = String(r.reproductionNumber), status = String(r.status), path = `/reproductions/${id}`;
          return (
            <RegisterRow key={id} status={status} meta={<bdi>{number} · {fmtDate(String(r.creationDate))} · {String(r.masterFilename)}{r.expiryDate ? say(" · Expires {value}", { value: fmtDate(String(r.expiryDate)) }) : ""}</bdi>}
              title={<>{say("Photographer:")}{" "}{String(r.creatorPhotographer)}{" "}{say("· Rights:")}{" "}{String(r.rightsOwner)}</>}
              detail={<><Link href={`/catalogue/${r.artworkId}`} className="text-accent underline">{String(r.artworkLabel ?? say("Open object"))}</Link>{r.licenseTerms ? say("\nTerms: {licenseTerms}", { licenseTerms: r.licenseTerms }) : ""}{r.permittedUses ? say("\nPermitted: {permittedUses}", { permittedUses: r.permittedUses }) : ""}</>}>
              {may && status === "master_archived" && (
                <Button size="sm" variant="outline" onClick={() => ask({
                  title: say("License {number}", { number: number }), desc: say("Record what is permitted."), submit: say("Record licence"), path,
                  fields: [
                    { key: "licenseTerms", label: say("Licence terms"), type: "textarea", required: true },
                    { key: "permittedUses", label: say("Permitted uses"), required: true },
                    { key: "expiryDate", label: say("Expiry date"), type: "date" },
                  ],
                  body: (v) => given({ ...v, status: "licensed" }), done: say("Licence recorded"),
                })}>{say("License")}</Button>
              )}
              {may && ["master_archived", "licensed"].includes(status) && (
                <Button size="sm" variant="ghost" onClick={() => ask({ title: say("Restrict {number}", { number: number }), desc: say("No further reuse until the restriction is lifted."), submit: say("Restrict"), path, body: () => ({ status: "restricted" }), done: say("Reproduction restricted") })}>{say("Restrict")}</Button>
              )}
            </RegisterRow>
          );
        })}
      </RegisterPanel>
      {dialog}
    </>
  );
}
