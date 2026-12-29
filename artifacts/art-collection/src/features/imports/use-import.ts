import { say, serverText } from "../../lib/i18n/phrase.ts";
import { useCallback, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiJson } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";
import { useRefresh } from "@/lib/use-refresh";
import { readDraft, writeDraft } from "@/lib/drafts";
import { useAppRuntime } from "@/lib/settings-context";
import { errMsg } from "@/lib/format";
import { fileToBase64 } from "./files";
import type { EntityType, MigrationBatch, Options, ParseResponse, SourceSystem, ValidateResponse } from "./types";

const PENDING = "import-operation";
type Outcome = Pick<MigrationBatch, "batchCode" | "createdCount" | "skippedCount" | "entityType" | "status">;
/** crypto.randomUUID is missing on plain http, as on a local network. */
const newId = () => "10000000-1000-4000-8000-100000000000".replace(/[018]/g, (c) => (Number(c) ^ (crypto.getRandomValues(new Uint8Array(1))[0]! & (15 >> (Number(c) / 4)))).toString(16));
type Loaded = { name: string; data: string; parsed: ParseResponse };

/**
 * One import draft. Every change to what is being imported starts a new
 * generation, so an answer about an earlier file, sheet or mapping is ignored.
 */
export function useImport() {
  const { toast } = useToast();
  const refresh = useRefresh();
  const client = useQueryClient();
  const scope = useAppRuntime().operator!.draftScope!;
  // The name of an import that was sent and not yet answered, also after a reload.
  const [pending, setPending] = useState(() => readDraft<string>(scope, PENDING));
  const remember = (id: string | null) => {
    writeDraft(scope, PENDING, id);
    setPending(id);
  };
  const [entityType, setEntity] = useState<EntityType>("artworks");
  const [sourceSystem, setSource] = useState<SourceSystem>("mondoir_template");
  const [options, setOptions] = useState<Options>({ duplicatePolicy: "fail", dateOrder: "DMY", decimalLocale: "standard" });
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [validation, setValidation] = useState<ValidateResponse | null>(null);
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState<null | "parse" | "validate" | "commit">(null);
  const generation = useRef(0);
  const inFlight = useRef<AbortController | null>(null);

  /** Forgets what was checked and abandons whatever is still being asked. */
  const restart = () => {
    inFlight.current?.abort();
    inFlight.current = new AbortController();
    setValidation(null);
    setBusy(null);
    return { id: ++generation.current, signal: inFlight.current.signal };
  };
  const clear = () => {
    restart();
    setLoaded(null);
    setMapping({});
    setNotes("");
  };
  const post = <T,>(path: string, body: unknown, signal?: AbortSignal) => apiJson<T>(path, { method: "POST", body: JSON.stringify(body), signal });

  async function ask(run: ReturnType<typeof restart>, kind: "parse" | "validate", work: () => Promise<void>, failure: string) {
    setBusy(kind);
    try {
      await work();
    } catch (error) {
      if (run.id === generation.current) toast({ title: failure, description: errMsg(error), variant: "destructive" });
    } finally {
      if (run.id === generation.current) setBusy(null);
    }
  }

  async function parse(run: ReturnType<typeof restart>, name: string, data: string, entity: EntityType, source: SourceSystem, sheetName?: string) {
    const parsed = await post<ParseResponse>("/migrations/parse", { entityType: entity, sourceSystem: source, filename: name, dataBase64: data, ...(sheetName ? { sheetName } : {}) }, run.signal);
    if (run.id !== generation.current) return;
    setLoaded({ name, data, parsed });
    setMapping(parsed.suggestedMapping);
    toast({ title: say("Read {totalRows} row(s) from {filename}", { totalRows: parsed.totalRows, filename: parsed.filename }), description: say("Check the column mapping, then run the dry run.") });
  }

  const open = (file: File) => {
    clear();
    const run = restart();
    void ask(run, "parse", async () => {
      const data = await fileToBase64(file);
      if (run.id === generation.current) await parse(run, file.name, data, entityType, sourceSystem);
    }, say("Could not read the spreadsheet"));
  };

  /** Reads the same file again, for another sheet or another source system. */
  const reread = (source: SourceSystem, sheetName?: string) => {
    if (!loaded) return;
    const { name, data } = loaded;
    const run = restart();
    void ask(run, "parse", () => parse(run, name, data, entityType, source, sheetName), say("Could not read the spreadsheet"));
  };

  const request = () => ({
    entityType,
    filename: loaded!.parsed.filename,
    dataBase64: loaded!.data,
    mapping,
    ...options,
    ...(loaded!.parsed.sheetName ? { sheetName: loaded!.parsed.sheetName } : {}),
  });

  const validate = () => {
    if (!loaded) return;
    const run = restart();
    void ask(run, "validate", async () => {
      const result = await post<ValidateResponse>("/migrations/validate", request(), run.signal);
      if (run.id !== generation.current) return;
      setValidation(result);
    }, say("Validation failed"));
  };

  const report = async (batch: Outcome) => {
    toast({ title: say("Batch {batchCode} imported", { batchCode: batch.batchCode }), description: say("{createdCount} {entityType} record(s) added, {skippedCount} row(s) skipped.", { createdCount: batch.createdCount, entityType: batch.entityType, skippedCount: batch.skippedCount }) });
    remember(null);
    clear();
    refresh();
    await client.invalidateQueries({ queryKey: ["migration-batches"] });
  };

  /**
   * Gets a definite answer about an import whose reply never arrived. An import
   * that has not committed by now is stopped, so it cannot happen afterwards.
   */
  const recover = useCallback(async (id: string) => {
    setBusy("commit");
    try {
      const outcome = await apiJson<{ state: string; batch: Outcome | null; error: string | null }>(`/migrations/operations/${id}/settle`, { method: "POST" });
      if (outcome.state === "committed" && outcome.batch?.status === "committed") await report(outcome.batch);
      else {
        remember(null);
        if (outcome.state === "committed") toast({ title: say("The import was recorded and later rolled back. Check the batch history.") });
        else if (outcome.state === "invalidated") toast({ title: say("The collection was restored from a backup after this import was sent. Check the batch history before importing again."), variant: "destructive" });
        else if (outcome.state === "unknown") toast({ title: say("The result of the last import cannot be found. Check the batch history before importing again."), variant: "destructive" });
        else toast({ title: say("Nothing was imported"), description: (outcome.error && serverText(outcome.error)) || say("The server did not receive or did not complete the import. You can run it again."), variant: "destructive" });
      }
      await client.invalidateQueries({ queryKey: ["import-operations"] });
    } catch {
      // Still unknown: the notice stays, with its button to ask again.
    } finally {
      setBusy(null);
    }
  }, [scope]);
  // Imports with no answer yet, also from another tab or an earlier sign-in.
  const waiting = useQuery({ queryKey: ["import-operations"], queryFn: () => apiJson<{ operations: { id: string }[] }>("/migrations/operations") });
  const unanswered = pending ?? waiting.data?.operations[0]?.id ?? null;

  /** Not abandonable: the server finishes it, and the screen stays locked until it answers. */
  async function commit() {
    if (!loaded || !validation || unanswered) return;
    setBusy("commit");
    // Every confirmed import has its own reference, so a repeat is never silent.
    const operationId = newId();
    remember(operationId);
    try {
      await report(await post<MigrationBatch>("/migrations/commit", { ...request(), sourceSystem, validationToken: validation.validationToken, notes: notes.trim() || undefined, operationId }));
    } catch {
      // Whatever the failure looked like, only the server knows what happened.
      await recover(operationId);
    }
  }

  return {
    entityType, sourceSystem, options, loaded, mapping, validation, notes, busy,
    setNotes, open, validate, commit, clear, pending: unanswered, recover: () => (unanswered ? recover(unanswered) : undefined),
    setSheet: (sheet: string) => reread(sourceSystem, sheet),
    setEntity: (next: EntityType) => { clear(); setEntity(next); },
    setSource: (next: SourceSystem) => { setSource(next); if (loaded) reread(next, loaded.parsed.sheetName); },
    setOptions: (change: Partial<Options>) => { restart(); setOptions((value) => ({ ...value, ...change })); },
    setColumn: (field: string, header: string) => { restart(); setMapping((value) => ({ ...value, [field]: header })); },
  };
}
export type Import = ReturnType<typeof useImport>;
