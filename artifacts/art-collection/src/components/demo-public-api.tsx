// What a website receives from the publishing API, shown in the demonstration.
// The request goes to the server running in this browser, with a real key.
import { useState } from "react";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { getCsrfToken } from "@/components/auth-gate";
import { useAppRuntime } from "@/lib/settings-context";
import { DEMO_STRINGS } from "./demo-strings";

const STORED_KEY = "mondoir-demo-public-key";
const PATH = "/api/v1/public/artworks";

async function createKey() {
  const response = await fetch("/api/api-keys", {
    method: "POST",
    headers: { "content-type": "application/json", "x-csrf-token": getCsrfToken() },
    body: JSON.stringify({ name: "Public preview (demonstration)", scopes: "read:artworks" }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  localStorage.setItem(STORED_KEY, data.plaintextKey);
  return data.plaintextKey as string;
}

async function publicResponse() {
  const read = (key: string) => fetch(PATH, { headers: { "x-api-key": key } });
  let response = await read(localStorage.getItem(STORED_KEY) ?? (await createKey()));
  // The stored key may have been revoked in the key panel.
  if (response.status === 401) response = await read(await createKey());
  return `GET ${PATH}\nHTTP ${response.status}\n\n${JSON.stringify(await response.json(), null, 2)}`;
}

export function DemoPublicApi() {
  const { lang } = useAppRuntime();
  const [output, setOutput] = useState("");
  if (import.meta.env.VITE_DEMO_MODE !== "true") return null;
  const words = DEMO_STRINGS[lang];
  return (
    <Panel title={words.publicApi}>
      <div className="space-y-3 p-5">
        <p className="text-sm text-muted-foreground">{words.publicApiHint}</p>
        <Button type="button" variant="outline" className="min-h-11" data-testid="button-demo-public-api" onClick={() => void publicResponse().then(setOutput, (error: Error) => setOutput(error.message))}>
          {words.publicApiShow}
        </Button>
        {output && (
          <pre dir="ltr" tabIndex={0} className="max-h-96 overflow-auto border border-border bg-muted/40 p-3 text-start font-mono text-xs" data-testid="text-demo-public-api">
            {output}
          </pre>
        )}
      </div>
    </Panel>
  );
}
