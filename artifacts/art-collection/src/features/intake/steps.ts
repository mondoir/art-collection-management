import type { TranslationKey } from "@/lib/i18n";

export type Track = "arrival" | "backlog";
export type IntakeForm = "entry" | "location" | "record" | "movement" | "condition" | "valuation";

/** What the server found for one object. */
export interface Evidence {
  item: { id: number; title: string; number: string; accessionNumber: string | null; location: string | null };
  entry: { id: number; reference: string; date: string; status: string; open: boolean } | null;
  receiptItems: OpenItem[];
  receiptTotal: number;
  earlierCondition: { date: string } | null;
  acquisition: { reference: string; status: string } | null;
  condition: { date: string } | null;
  movement: { date: string; location: string } | null;
  hasImage: boolean;
  valuation: { date: string } | null;
  valuationRestricted: boolean;
  earlierTicks: string[];
}

export interface OpenItem {
  id: number;
  title: string;
  number: string;
  receiptId: number | null;
  outstanding: ("condition" | "location" | "image")[];
}
export const OUTSTANDING = { condition: "inCondition", location: "inLocation", image: "inPhoto" } as const;

export interface IntakeStep {
  key: string;
  title: TranslationKey;
  desc: TranslationKey;
  action: TranslationKey;
  permission: "canMutateCatalogue" | "canManageLoans" | "canLogCondition" | "canViewValuations";
  done: boolean;
  /** The record that proves it. */
  proof?: string | null;
  optional?: boolean;
  needsItem?: boolean;
  once?: boolean;
  restricted?: boolean;
  earlierTick?: boolean;
  form?: IntakeForm;
  href?: string;
}

const join = (...parts: (string | null | undefined)[]) => parts.filter(Boolean).join(" · ") || null;

/** A step is done only when its record exists. */
export function intakeSteps(track: Track, data: Evidence | undefined): IntakeStep[] {
  const ticked = (key: string) => data?.earlierTicks.includes(key);
  const condition = (key: string): IntakeStep => ({
    key, title: "inCondition", desc: "inConditionDesc", action: "inConditionDo", permission: "canLogCondition", needsItem: true,
    done: Boolean(data?.condition), proof: data?.condition?.date, form: "condition", earlierTick: ticked(key),
  });
  const valuation = (key: string): IntakeStep => ({
    key, title: "inValuation", desc: "inValuationDesc", action: "inValuationDo", permission: "canViewValuations", needsItem: true, optional: true,
    done: Boolean(data?.valuation), proof: data?.valuation?.date, restricted: data?.valuationRestricted, form: "valuation", earlierTick: ticked(key),
  });
  const placed = join(data?.item.location, data?.movement?.date);
  if (track === "arrival")
    return [
      {
        key: "a1", title: "inEntry", desc: "inEntryDesc", action: "inEntryDo", permission: "canManageLoans",
        // An arrival that has ended leaves room for the next one.
        done: Boolean(data?.entry), proof: join(data?.entry?.reference, data?.entry?.date), form: "entry", once: data?.entry?.open ?? true, earlierTick: ticked("a1"),
      },
      condition("a3"),
      {
        key: "a4", title: "inLocation", desc: "inMoveDesc", action: "inMoveDo", permission: "canMutateCatalogue", needsItem: true,
        done: Boolean(data?.movement), proof: placed, form: "movement", earlierTick: ticked("a4"),
      },
      valuation("a5"),
      {
        key: "a2", title: "inAccession", desc: "inAccessionDesc", action: "inAccessionDo", permission: "canManageLoans", needsItem: true, optional: true,
        done: Boolean(data?.item.accessionNumber), proof: data?.item.accessionNumber ?? join(data?.acquisition?.reference), href: "/governance", earlierTick: ticked("a2"),
      },
    ];
  return [
    {
      key: "b1", title: "inLocation", desc: "inStoreDesc", action: data ? "inMoveDo" : "inStoreDo", permission: "canMutateCatalogue",
      done: Boolean(data?.item.location), proof: placed, form: data ? "movement" : "location", earlierTick: ticked("b1"),
    },
    {
      key: "b2", title: "inRecord", desc: "inRecordDesc", action: "inRecordDo", permission: "canMutateCatalogue", once: true,
      done: Boolean(data), proof: data?.item.number, form: "record",
    },
    {
      key: "b3", title: "inPhoto", desc: "inPhotoDesc", action: "inPhotoDo", permission: "canMutateCatalogue", needsItem: true,
      done: Boolean(data?.hasImage), href: data ? `/catalogue/${data.item.id}` : undefined, earlierTick: ticked("b3"),
    },
    condition("b4"),
    valuation("b5"),
  ];
}
