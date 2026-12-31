import { apiJson } from "@/components/system-ops/types";

export type ScanMatch = { type: "object" | "location"; id: number; number: string; title: string };
export type ObjectLabel = { id: number; number: string; title: string; artist: string };
export type LocationLabel = { id: number; number: string; title: string };

export const resolveScan = (code: string) => apiJson<{ matches: ScanMatch[] }>(`/scan?code=${encodeURIComponent(code)}`);
export const objectLabels = (ids: number[]) => apiJson<ObjectLabel[]>(`/labels/objects?ids=${ids.join(",")}`);
export const locationLabels = () => apiJson<LocationLabel[]>("/labels/locations");
