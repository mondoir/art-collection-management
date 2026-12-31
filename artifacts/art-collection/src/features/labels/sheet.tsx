import { createPortal } from "react-dom";
import { pagesOf, type LabelFormat } from "./formats";
import { Label, type LabelContent } from "./label";
import "./labels.css";

/** The pages as they print. Kept outside the application frame so nothing else is printed. */
export function PrintSheet({ items, format }: { items: LabelContent[]; format: LabelFormat }) {
  const { page, label, columns, margin, gap } = format;
  return createPortal(
    <div className="print-sheet" data-testid="print-sheet">
      <style>{`@page { size: ${page.width}mm ${page.height}mm; margin: 0; }`}</style>
      {pagesOf(items, format).map((group, index) => (
        // A hair under the paper height, so rounding never adds an empty page.
        <div key={index} className="print-page" style={{ width: `${page.width}mm`, height: `${page.height - 0.3}mm` }}>
          {group.map((content, at) => (
            <div key={content.key} style={{ position: "absolute", left: `${margin.left + (at % columns) * (label.width + gap.column)}mm`, top: `${margin.top + Math.floor(at / columns) * (label.height + gap.row)}mm` }}>
              <Label content={content} format={format} />
            </div>
          ))}
        </div>
      ))}
    </div>,
    document.body,
  );
}
