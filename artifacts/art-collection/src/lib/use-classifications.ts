import { useListArtworkClassifications } from "@workspace/api-client-react";
import { CLASSIFICATIONS } from "../../../../lib/catalogue-vocabulary.mjs";

/** The offered classifications, and any other one that records already carry. */
export function useClassifications(): string[] {
  const { data } = useListArtworkClassifications();
  const others = (data ?? []).filter((term) => !CLASSIFICATIONS.includes(term));
  return [...CLASSIFICATIONS, ...others];
}
