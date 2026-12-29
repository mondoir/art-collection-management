import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import {
  useListVault,
  useReviewVault,
  useUploadDocumentAsset,
  VaultType,
  getListVaultQueryKey,
  getGetArtworkQueryKey,
} from "@workspace/api-client-react";
import { useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg, human } from "@/lib/format";
import { safeHref } from "@/lib/safe-url";
const maxPdf = 10 * 1024 * 1024;
export function Vault({ id, title }: { id: number; title: string }) {
  const { operator, t } = useAppRuntime();
  const role = operator?.user.role;
  const admin = role === "super_admin";
  const types =
    admin || role === "registrar"
      ? Object.values(VaultType)
      : role === "curator"
        ? [VaultType.general]
        : role === "conservator"
          ? [VaultType.condition]
          : [];
  const [pending, setPending] = useState(false);
  const [q, setQ] = useState("");
  const [pages, setPages] = useState([0]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [type, setType] = useState<VaultType>();
  const qc = useQueryClient();
  const files = useListVault({
    ...(pending ? { review: "pending" as const } : { artworkId: id }),
    q,
    after: pages.at(-1),
  });
  const upload = useUploadDocumentAsset();
  const review = useReviewVault();
  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError("");
    try {
      await action();
      setPages([0]);
      setQ("");
      setType(undefined);
      await Promise.all([
        qc.invalidateQueries({ queryKey: getListVaultQueryKey() }),
        qc.invalidateQueries({ queryKey: getGetArtworkQueryKey(id) }),
      ]);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="space-y-4 rounded border p-4 text-sm">
      <strong>{title}</strong>
      {admin && (
        <label className="flex min-h-11 items-center gap-2">
          <input
            type="checkbox"
            checked={pending}
            onChange={(e) => {
              setPending(e.target.checked);
              setPages([0]);
              setType(undefined);
              setQ("");
              setError("");
            }}
          />
          {t("vaultPending")}
        </label>
      )}
      {types.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="inp min-h-11"
            aria-label={t("type")}
            value={type ?? ""}
            onChange={(e) => setType(types.find((x) => x === e.target.value))}
          >
            <option value="">{t("type")}</option>
            {types.map((x) => (
              <option key={x} value={x}>
                {human(x)}
              </option>
            ))}
          </select>
          {!pending && (
            <label className="block">
              {t("artTabDocuments")}{" "}{say("(PDF)")}<input
                type="file"
                className="block min-h-11 w-full"
                accept="application/pdf"
                disabled={!type || busy}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = "";
                  if (!file || !type) return;
                  if (file.size > maxPdf) {
                    setError(t("vaultSize"));
                    return;
                  }
                  void run(async () => {
                    const dataBase64 = await new Promise<string>(
                      (resolve, reject) => {
                        const reader = new FileReader();
                        reader.onerror = () => reject(reader.error);
                        reader.onload = () => resolve(String(reader.result));
                        reader.readAsDataURL(file);
                      },
                    );
                    await upload.mutateAsync({
                      data: {
                        artworkId: id,
                        documentType: type,
                        filename: file.name,
                        dataBase64,
                      },
                    });
                  });
                }}
              />
            </label>
          )}
        </div>
      )}
      <form
        key={String(pending)}
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setPages([0]);
          setQ(String(new FormData(e.currentTarget).get("q") ?? ""));
        }}
      >
        <input
          className="inp min-h-11 min-w-0"
          name="q"
          aria-label={t("search")}
          maxLength={150}
          type="search"
        />
        <Button className="min-h-11">{t("search")}</Button>
      </form>
      {error && <p role="alert">{error}</p>}
      {files.isError ? (
        <p role="alert">
          {errMsg(files.error)}{" "}
          <Button onClick={() => files.refetch()}>{t("retry")}</Button>
        </p>
      ) : files.isFetching || busy ? (
        <p role="status">{t("loading")}</p>
      ) : files.data?.length ? (
        <ul>
          {files.data.map((file) => (
            <li
              key={file.id}
              className="flex flex-wrap items-center gap-3 border-b"
            >
              <a
                className="inline-flex min-h-11 items-center break-all underline"
                href={safeHref(file.documentUrl) ?? undefined}
                target="_blank"
                rel="noreferrer"
              >
                {file.filename}
              </a>
              {human(file.documentType)}
              {pending && (
                <Button
                  className="min-h-11"
                  disabled={!type || busy}
                  onClick={() => {
                    if (
                      type &&
                      window.confirm(
                        `${file.filename} → ${title} (${human(type)})?`,
                      )
                    )
                      void run(() =>
                        review.mutateAsync({
                          id: file.documentUrl.split("/").at(-1)!,
                          data: { documentType: type, artworkId: id },
                        }),
                      );
                  }}
                >
                  {t("vaultLink")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p>{t("vaultEmpty")}</p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={pages.length === 1 || busy}
          onClick={() => setPages(pages.slice(0, -1))}
        >
          {t("previousPage")}
        </Button>
        <Button
          variant="outline"
          disabled={files.data?.length !== 50 || busy}
          onClick={() => setPages([...pages, files.data!.at(-1)!.id])}
        >
          {t("nextPage")}
        </Button>
      </div>
    </section>
  );
}
