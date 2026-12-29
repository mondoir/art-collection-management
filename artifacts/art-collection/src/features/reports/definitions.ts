import { audit, condition, loans } from "./event-reports";
import { accession, insurance, inventory } from "./work-reports";

export const REPORTS = [
  accession,
  insurance,
  inventory,
  condition,
  loans,
  audit,
];
