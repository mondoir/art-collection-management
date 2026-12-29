// Spreadsheet importers may trim controls, Unicode separators and invisible formatting marks.
export function csvCell(value) {
  let text = value == null ? "" : String(value);
  if (
    !/^-\d+(?:\.\d+)?$/.test(text) &&
    /^(?:[\t\r\n]|[\s\p{Cc}\p{Cf}]*[=+@\-＝＋＠－])/u.test(text)
  )
    text = "'" + text;
  return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}
