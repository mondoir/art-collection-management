import { csvCell } from "../../../../../lib/csv-cell.mjs";

const PIECE = 1024 * 1024;
/**
 * A CSV written a line at a time. Finished pieces leave the script heap: the
 * browser keeps them as files when they are many. Nothing is offered to the
 * user before `save`.
 */
export function csvFile(columns: string[]) {
  // The mark tells spreadsheet programs that this is UTF-8.
  let text = "\uFEFF" + columns.map(csvCell).join(",");
  const pieces: Blob[] = [];
  return {
    add(row: unknown[]) {
      text += "\r\n" + row.map(csvCell).join(",");
      if (text.length < PIECE) return;
      pieces.push(new Blob([text]));
      text = "";
    },
    save(name: string) {
      const url = URL.createObjectURL(
        new Blob([...pieces, text], { type: "text/csv;charset=utf-8" }),
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = `${name}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // A large file is still being copied when click returns.
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
  };
}
