import { ensureRecentPassword } from "@/features/confirm-password/ensure";
import { say } from "@/lib/i18n/phrase";
import { useState } from "react";
import { KeyRound, Copy, Check, Play, Trash2, Loader2, Code2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useListApiKeys, useCreateApiKey, useRevokeApiKey, getListApiKeysQueryKey } from "@workspace/api-client-react";
import { Panel, Pill, Field, SkeletonRows } from "@/components/kit";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { errMsg, fmtDate } from "@/lib/format";
import { useAppRuntime } from "@/lib/settings-context";

/** Where the application is served from, which need not be the root of the host. */
const API = `${import.meta.env.BASE_URL}api`.replace(/\/\/api$/, "/api");

/** Keys and a test console, for connecting websites and other software. Folded away from everyday publishing. */
export function ApiAccess() {
  const { t } = useAppRuntime();
  const { toast } = useToast();
  const qc = useQueryClient();
  const [pendingRevokeKey, setPendingRevokeKey] = useState<{ id: number; name: string } | null>(null);
  const { data: keys, isLoading: keysLoading } = useListApiKeys();
  const [keyName, setKeyName] = useState("");
  const [scopes, setScopes] = useState("read:published");
  const [newPlaintextKey, setNewPlaintextKey] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showKey, setShowKey] = useState(false);

  const [testKey, setTestKey] = useState("");
  const [testEndpoint, setTestEndpoint] = useState("/v1/public/artworks");
  const [testOutput, setTestOutput] = useState<string | null>(null);
  const [testRunning, setTestRunning] = useState(false);

  const createKey = useCreateApiKey({
    mutation: {
      onSuccess: (created) => {
        setKeyName("");
        setNewPlaintextKey(created.plaintextKey);
        qc.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
        toast({ title: t("pubToastKeyIssued"), description: t("pubToastKeyIssuedDesc") });
      },
      onError: (e) => toast({ title: t("pubToastKeyCreateFailed"), description: errMsg(e), variant: "destructive" }),
    },
  });

  const revokeKey = useRevokeApiKey({
    mutation: {
      onSuccess: () => {
        qc.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
        toast({ title: t("pubToastKeyRevoked") });
      },
      onError: (e) => toast({ title: t("pubToastKeyRevokeFailed"), description: errMsg(e), variant: "destructive" }),
    },
  });

  const runLiveTest = async () => {
    if (!testKey.trim()) {
      toast({ title: t("pubToastKeyRequired"), description: t("pubToastKeyRequiredDesc"), variant: "destructive" });
      return;
    }
    setTestRunning(true);
    setTestOutput(null);
    try {
      const res = await fetch(`${API}${testEndpoint}`, {
        headers: { "X-API-Key": testKey.trim() },
      });
      const status = `HTTP ${res.status} ${res.ok ? t("pubTestOk") : t("pubTestRefused")}`;
      const text = await res.text();
      try {
        setTestOutput(`${status}\n\n${JSON.stringify(JSON.parse(text), null, 2)}`);
      } catch {
        setTestOutput(`${status}\n\n${text}`);
      }
      qc.invalidateQueries({ queryKey: getListApiKeysQueryKey() });
    } catch (e) {
      setTestOutput(say("Request error: {value}", { value: errMsg(e) }));
    } finally {
      setTestRunning(false);
    }
  };

  // Say "copied" only when the browser says so. Plain HTTP often forbids the clipboard.
  const copy = async (key: string) => {
    try {
      await navigator.clipboard.writeText(key);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setShowKey(true);
      toast({ title: t("pubCopyFailed"), variant: "destructive" });
    }
  };
  return (
    <details className="rounded-md border border-card-border bg-card">
      <summary className="min-h-11 cursor-pointer px-5 py-3 font-medium" data-testid="summary-api-access">{t("pubAdvanced")}</summary>
      <div className="space-y-5 p-4">
        <Panel title={t("pubIssueKeyTitle")} eyebrow={t("pubIssueKeyEyebrow")}>
          <div className="space-y-4 p-5">
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                const data = { name: keyName.trim(), scopes };
                void ensureRecentPassword().then((allowed) => { if (allowed) createKey.mutate({ data }); });
              }}
            >
              <Field label={t("pubClientName")}>
                <input className="inp" required value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder={t("pubKeyNamePlaceholder")} data-testid="input-api-key-name" />
              </Field>
              <Field label={t("pubAccessScope")}>
                <select className="inp font-mono text-xs" dir="ltr" value={scopes} onChange={(e) => setScopes(e.target.value)}>
                  <option value="read:published">{t("pubScopePublished")}</option>
                  <option value="read:published,read:media">{t("pubScopeImages")}</option>
                </select>
              </Field>
              <Button type="submit" className="w-full" disabled={createKey.isPending} data-testid="button-create-api-key">
                {createKey.isPending ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <KeyRound className="me-2 h-4 w-4" />}
                {t("pubGenerateBtn")}
              </Button>
            </form>

            {newPlaintextKey && (
              <div className="rounded border border-accent bg-accent/10 p-3.5" data-testid="box-new-api-key">
                <div className="eyebrow text-accent">{t("pubCopyOnce")}</div>
                <div className="mt-1.5 break-all font-mono text-xs text-foreground" dir="ltr">{showKey ? newPlaintextKey : "\u2022".repeat(24)}</div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void copy(newPlaintextKey)}>
                    {copied ? <Check className="me-1.5 h-3.5 w-3.5" /> : <Copy className="me-1.5 h-3.5 w-3.5" />}
                    {copied ? t("pubCopied") : t("pubCopyKey")}
                  </Button>
                  <Button size="sm" variant="ghost" aria-pressed={showKey} onClick={() => setShowKey(!showKey)}>{t(showKey ? "pubHideKey" : "pubShowKey")}</Button>
                  <Button size="sm" variant="ghost" onClick={() => { setNewPlaintextKey(null); setShowKey(false); }}>{t("pubKeyDone")}</Button>
                </div>
              </div>
            )}

            <div className="ledger-rule" />
            <div className="eyebrow">{t("pubActiveKeys")}</div>
            {keysLoading ? (
              <SkeletonRows rows={2} />
            ) : !keys?.length ? (
              <p className="text-xs text-muted-foreground">{t("pubNoKeys")}</p>
            ) : (
              <ul className="divide-y divide-border text-xs">
                {keys.map((k) => (
                  <li key={k.id} className="flex items-center justify-between gap-2 py-2.5">
                    <div className="min-w-0">
                      <div className="font-medium">{k.name}</div>
                      <div className="font-mono text-[11px] text-muted-foreground" dir="ltr">
                        {say("{keyPrefix}... : {requestCount} reqs :", { keyPrefix: k.keyPrefix, requestCount: k.requestCount })}{" "}{k.lastUsedAt ? fmtDate(k.lastUsedAt, "d MMM HH:mm") : "unused"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Pill value={k.isRevoked ? "revoked" : "active"} />
                      {!k.isRevoked && (
                        <Button size="sm" variant="ghost" className="text-destructive" aria-label={say("Revoke {name}", { name: k.name })} onClick={() => setPendingRevokeKey({ id: k.id, name: k.name })}>
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>

      <Panel title={t("pubPlaygroundTitle")} eyebrow={t("pubPlaygroundEyebrow")}>
        <div className="grid gap-5 p-5 lg:grid-cols-[1fr_1.4fr]">
          <div className="min-w-0 space-y-3">
            <Field label={t("pubEndpoint")}>
              <select className="inp font-mono text-xs" dir="ltr" value={testEndpoint} onChange={(e) => setTestEndpoint(e.target.value)} data-testid="select-api-endpoint">
                <option value="/v1/public/artworks">{t("pubEndpointJson")}</option>
                <option value="/v1/public/artworks?includeImages=base64">{t("pubEndpointImages")}</option>
                <option value="/v1/public/artworks?format=xml">{t("pubEndpointXml")}</option>
                <option value="/v1/public/manifest">{t("pubEndpointManifest")}</option>
              </select>
            </Field>
            <Field label={t("pubApiKeyHeader")}>
              <input type="password" autoComplete="off" className="inp font-mono text-xs" dir="ltr" value={testKey} onChange={(e) => setTestKey(e.target.value)} placeholder="mcm_live_..." data-testid="input-test-api-key" />
            </Field>
            <Button onClick={runLiveTest} disabled={testRunning} data-testid="button-test-api">
              {testRunning ? <Loader2 className="me-2 h-4 w-4 animate-spin" /> : <Play className="me-2 h-4 w-4" />}
              {t("pubRunRequest")}
            </Button>
            <div className="min-w-0 overflow-hidden rounded border border-border bg-muted/40 p-3">
              <div className="mb-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                <Code2 className="h-3.5 w-3.5" /> {t("pubCurlExample")}
              </div>
              <pre className="w-full overflow-x-auto font-mono text-[11px] text-foreground" dir="ltr">
{say("curl -H \"X-API-Key: YOUR_API_KEY\" \\\n  \"{origin}{API}{testEndpoint}\"", { origin: window.location.origin, API: API, testEndpoint: testEndpoint })}
              </pre>
            </div>
            <div className="rounded border border-border bg-background/60 p-3 text-xs text-muted-foreground">
              <div className="font-medium text-foreground">{t("pubSyncHelpTitle")}</div>
              <p className="mt-1">{t("pubSyncHelpDesc")}</p>
            </div>
          </div>
          <div className="flex min-w-0 flex-col overflow-hidden">
            <div className="eyebrow mb-1.5">{t("pubLivePayload")}</div>
            <pre className="max-h-96 w-full flex-1 overflow-auto rounded border border-border bg-sidebar p-4 font-mono text-[11px] text-sidebar-foreground" dir="ltr" data-testid="pre-api-response">
              {testOutput ?? say("// Generate or paste an API key, then run live request.")}
            </pre>
          </div>
        </div>
      </Panel>

      <ConfirmDialog
        open={Boolean(pendingRevokeKey)}
        onOpenChange={(open) => !open && setPendingRevokeKey(null)}
        title={say("Revoke API key")}
        description={
          pendingRevokeKey
            ? say("Permanently revoke the API key \"{name}\"? Any external website or integration using this key will immediately stop authenticating.", { name: pendingRevokeKey.name })
            : ""
        }
        confirmLabel={say("Revoke API Key")}
        variant="destructive"
        pending={revokeKey.isPending}
        onConfirm={() => {
          if (!pendingRevokeKey) return;
          revokeKey.mutate(
            { id: pendingRevokeKey.id },
            { onSettled: () => setPendingRevokeKey(null) },
          );
        }}
      />
      </div>
    </details>
  );
}
