import { useEffect, useState } from "react";
import QRCode from "qrcode";
import JsBarcode from "jsbarcode";
import { fitsBarcode } from "../../../../../lib/scan-code.mjs";
import type { LabelFormat } from "./formats";

export type LabelContent = { key: string; number: string; title: string; subtitle?: string };

function barcode(text: string): string | null {
  if (!fitsBarcode(text)) return null;
  const canvas = document.createElement("canvas");
  JsBarcode(canvas, text, { format: "CODE128", displayValue: false, margin: 0, width: 3, height: 60 });
  return canvas.toDataURL("image/png");
}

/** One label: the number as text, as a QR code and as a barcode. */
export function Label({ content, format }: { content: LabelContent; format: LabelFormat }) {
  const [qr, setQr] = useState("");
  useEffect(() => {
    let current = true;
    void QRCode.toDataURL(content.number, { margin: 0, width: 360, errorCorrectionLevel: "M" }).then((url) => current && setQr(url));
    return () => {
      current = false;
    };
  }, [content.number]);
  const bars = barcode(content.number);
  const { width, height } = format.label;
  const side = Math.min(height - 4, width * 0.4);
  return (
    <div className="label" style={{ width: `${width}mm`, height: `${height}mm` }} data-testid={`label-${content.key}`}>
      {qr && <img src={qr} alt="" data-testid="label-qr" style={{ width: `${side}mm`, height: `${side}mm`, flex: "none" }} />}
      <div className="label-text">
        <bdi className="label-number">{content.number}</bdi>
        <bdi className="label-title">{content.title}</bdi>
        {content.subtitle && height > 26 && <bdi className="label-subtitle">{content.subtitle}</bdi>}
        {bars && <img src={bars} alt="" data-testid="label-barcode" style={{ width: "100%", height: `${Math.max(5, height * 0.22)}mm` }} />}
      </div>
    </div>
  );
}
