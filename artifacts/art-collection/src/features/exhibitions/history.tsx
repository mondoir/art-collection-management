import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { Panel } from "@/components/kit";
import { say } from "@/lib/i18n/phrase";
import { errMsg } from "@/lib/format";
import { artworkExhibitions, stateLabel, venueLine } from "./api";

/** The exhibitions one object has been in, or is listed for. */
export function ArtworkExhibitions({ artworkId }: { artworkId: number }) {
  const list = useQuery({ queryKey: ["exhibitions", "artwork", artworkId], queryFn: () => artworkExhibitions(artworkId) });
  return (
    <Panel title={say("Exhibition history")}>
      <div className="p-5 text-sm">
        <ul className="divide-y divide-border">
          {list.data?.map((show) => (
            <li key={show.id} className="py-2">
              <Link href={`/exhibitions/${show.id}`} className="inline-flex min-h-11 items-center break-words font-medium underline"><bdi>{show.title}</bdi></Link>
              <span className="ms-2 text-muted-foreground">{stateLabel(show.state)}</span>
              {show.venues.map((venue) => <span key={venue.id} className="block text-muted-foreground"><bdi>{venueLine(venue)}</bdi></span>)}
            </li>
          ))}
          {list.data && !list.data.length && <li className="text-muted-foreground">{say("Not in any exhibition yet.")}</li>}
        </ul>
        {list.error ? <p role="alert" className="text-destructive">{errMsg(list.error)}</p> : null}
      </div>
    </Panel>
  );
}
