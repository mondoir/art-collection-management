import type { Dispatch, SetStateAction } from "react";
import { RotateCcw, Save, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";

/** Paging through the terms, and what can be done with the language. */
export function TranslationFooter({ canEdit, saving, isSelectedCustom, modifiedCount, safePage, totalPages, setPage, total, pageSize, onDelete, onReset, onSave }: {
  canEdit: boolean;
  saving: boolean;
  isSelectedCustom: boolean;
  modifiedCount: number;
  safePage: number;
  totalPages: number;
  setPage: Dispatch<SetStateAction<number>>;
  total: number;
  pageSize: number;
  onDelete: () => void;
  onReset: () => void;
  onSave: () => void;
}) {
  const { t } = useAppRuntime();
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span>
          {t("teShowing", {
            from: total === 0 ? 0 : safePage * pageSize + 1,
            to: Math.min((safePage + 1) * pageSize, total),
            total: total,
          })}
        </span>
        <Button type="button" variant="outline" size="sm" disabled={safePage <= 0} onClick={() => setPage((p) => Math.max(0, p - 1))}>
          {t("tePrev")}
        </Button>
        <Button type="button" variant="outline" size="sm" disabled={safePage >= totalPages - 1} onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}>
          {t("teNext")}
        </Button>
      </div>

      {canEdit && (
        <div className="flex items-center gap-2 flex-wrap">
          {isSelectedCustom && (
            <Button type="button" variant="destructive" size="sm" disabled={saving} onClick={onDelete}>
              <Trash2 className="h-3.5 w-3.5 me-1.5" />
              {t("teDeleteLanguage")}
            </Button>
          )}
          <Button type="button" variant="outline" size="sm" disabled={saving || modifiedCount === 0} onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5 me-1.5" />
            {t("teResetLanguage")}
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={onSave}>
            <Save className="h-3.5 w-3.5 me-1.5" />
            {saving ? t("teSaving") : t("teSaveTranslations")}
          </Button>
        </div>
      )}
    </div>
  );
}
