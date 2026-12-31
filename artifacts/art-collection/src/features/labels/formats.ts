import { say } from "../../lib/i18n/phrase.ts";

/** Sizes in millimetres. A sheet has columns and rows; a label printer prints one per page. */
export type LabelFormat = {
  id: string;
  name: () => string;
  page: { width: number; height: number };
  label: { width: number; height: number };
  columns: number;
  rows: number;
  margin: { top: number; left: number };
  gap: { column: number; row: number };
};

export const LABEL_FORMATS: LabelFormat[] = [
  {
    id: "a4-21", name: () => say("A4 sheet, 21 labels (63.5 x 38.1 mm)"),
    page: { width: 210, height: 297 }, label: { width: 63.5, height: 38.1 }, columns: 3, rows: 7, margin: { top: 15.1, left: 7.2 }, gap: { column: 2.5, row: 0 },
  },
  {
    id: "letter-30", name: () => say("US Letter sheet, 30 labels (2.625 x 1 in)"),
    page: { width: 215.9, height: 279.4 }, label: { width: 66.6, height: 25.4 }, columns: 3, rows: 10, margin: { top: 12.7, left: 4.8 }, gap: { column: 3.2, row: 0 },
  },
  {
    id: "roll-62x29", name: () => say("Label printer, 62 x 29 mm"),
    page: { width: 62, height: 29 }, label: { width: 62, height: 29 }, columns: 1, rows: 1, margin: { top: 0, left: 0 }, gap: { column: 0, row: 0 },
  },
  {
    id: "roll-100x50", name: () => say("Label printer, 100 x 50 mm"),
    page: { width: 100, height: 50 }, label: { width: 100, height: 50 }, columns: 1, rows: 1, margin: { top: 0, left: 0 }, gap: { column: 0, row: 0 },
  },
];

export function pagesOf<T>(items: T[], format: LabelFormat): T[][] {
  const size = format.columns * format.rows;
  return Array.from({ length: Math.ceil(items.length / size) }, (_, page) => items.slice(page * size, (page + 1) * size));
}
