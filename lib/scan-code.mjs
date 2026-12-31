// The one definition of what a label code contains, shared by the server and the screens.
// QR code and barcode both hold the number printed beside them, never a web address:
// a label must mean the same with no network and after a server move.

/** What was scanned or typed, or null when it cannot be a number of ours. */
export function readScan(input) {
  if (typeof input !== "string") return null;
  const text = input.trim();
  return text && text.length <= 500 ? text : null;
}

/** Code 128 carries printable ASCII only; other numbers get a QR code alone. */
export const fitsBarcode = (text) => /^[\x20-\x7e]{1,40}$/.test(text);
