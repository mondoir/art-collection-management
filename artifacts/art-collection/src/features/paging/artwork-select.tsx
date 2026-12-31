import { locationName } from "@/lib/location-label";
import { useState } from "react";
import { useGetArtwork } from "@workspace/api-client-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogTrigger,
  DialogContent,
  DialogTitle,
} from "@/components/ui/dialog";
import { useAppRuntime } from "@/lib/settings-context";
import { usePages } from "./use-pages";
type Props = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  allowNone?: boolean;
  "aria-describedby"?: string;
};
export function ArtworkSelect({
  value,
  onChange,
  id,
  allowNone,
  "aria-describedby": help,
}: Props) {
  const { t } = useAppRuntime();
  const [open, setOpen] = useState(false);
  const pg = usePages("artworks", {}, open);
  const selected = useGetArtwork(Number(value), {
    query: { enabled: !!value },
  });
  const choose = (v: string) => {
    onChange(v);
    setOpen(false);
    pg.setQuery("");
    pg.setPage(1);
  };
  const label = (a: {
    title: string;
    accessionNumber?: string | null;
    objectNumber?: string | null;
  }) => `${a.accessionNumber ?? a.objectNumber ?? ""} : ${a.title}`;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button
          type="button"
          id={id}
          aria-describedby={help}
          variant="outline"
          className="min-h-11 w-full justify-start"
          data-testid="select-artwork"
        >
          <span className="truncate">
            {selected.data
              ? label(selected.data)
              : selected.isLoading
                ? t("loading")
                : value
                  ? `#${value}`
                  : t("search") + " · " + t("object")}
          </span>
        </Button>
      </DialogTrigger>
      <DialogContent
        className="max-h-[90dvh] overflow-auto"
        aria-describedby={undefined}
      >
        <DialogTitle>{t("object")}</DialogTitle>
        <input
          type="search"
          className="inp min-h-11"
          aria-label={t("search")}
          placeholder={t("search")}
          value={pg.query}
          onChange={(e) => pg.setQuery(e.target.value)}
        />
        {allowNone && (
          <Button type="button" variant="outline" onClick={() => choose("")}>
            {t("none")}
          </Button>
        )}
        {pg.isLoading || pg.waiting ? (
          <p role="status">{t("loading")}</p>
        ) : pg.isError ? (
          <Button type="button" onClick={() => pg.refetch()}>
            {t("retry")}
          </Button>
        ) : !pg.pageItems.length ? (
          <p role="status">{t("catEmptyFiltered")}</p>
        ) : (
          <ul className="divide-y">
            {pg.pageItems.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  className="min-h-11 w-full rounded p-2 text-start hover:bg-muted focus-visible:ring-2"
                  onClick={() => choose(String(a.id))}
                >
                  {label(a)}
                  <small className="block text-muted-foreground">
                    {a.artistMaker} {a.currentLocationName && locationName(a.currentLocationName)}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex flex-wrap items-center justify-between">
          <Button
            type="button"
            disabled={pg.page <= 1}
            onClick={() => pg.setPage(pg.page - 1)}
          >
            {t("previousPage")}
          </Button>
          <span>
            {pg.startIndex}–{pg.endIndex} / {pg.totalItems}
          </span>
          <Button
            type="button"
            disabled={pg.page >= pg.totalPages}
            onClick={() => pg.setPage(pg.page + 1)}
          >
            {t("nextPage")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
