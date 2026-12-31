import { Page, PageHeader, Panel } from "@/components/kit";
import { ReleaseList } from "@/features/release-notes/list";
import { say } from "@/lib/i18n/phrase";
import data from "../../../../lib/release-notes.json";
import { readReleases } from "../../../../lib/release-notes.mjs";

// Part of the application itself, so it reads without a network.
const releases = readReleases(data);

export default function WhatsNew() {
  return (
    <Page>
      <PageHeader eyebrow={say("Release notes")} title={say("What's New")} desc={say("Changes in this version and the ones before it. The notes are written in English.")} />
      <Panel>
        <div className="p-5 text-sm text-muted-foreground"><ReleaseList releases={releases} /></div>
      </Panel>
    </Page>
  );
}
