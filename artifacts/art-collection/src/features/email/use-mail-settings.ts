import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { errMsg } from "@/lib/format";
import { sessionApi } from "@/lib/session-api";
import { useAppRuntime } from "@/lib/settings-context";

interface Integration {
  name: "smtp" | "origin";
  source: "app" | "server" | "none";
  serverAvailable: boolean;
  locked: boolean;
  revision: number;
  settings: Record<string, string | number | boolean> | null;
  secret: "set" | "unreadable" | "none";
}
export interface EmailStatus {
  configured: boolean;
  problem: string | null;
  from: string | null;
  publicUrl: string | null;
  history: { id: number; kind: string; status: "sending" | "sent" | "failed"; issue: string | null; at: string; email: string }[];
}
export interface Draft {
  publicUrl: string;
  host: string;
  port: string;
  security: string;
  user: string;
  from: string;
  password: string;
}
const EMPTY: Draft = { publicUrl: "", host: "", port: "587", security: "starttls", user: "", from: "", password: "" };

export function useMailSettings() {
  const { t } = useAppRuntime();
  const status = useQuery({ queryKey: ["email-status"], queryFn: () => sessionApi<EmailStatus>("/system/email") });
  const saved = useQuery({
    queryKey: ["integrations"],
    queryFn: async () => {
      const { integrations } = await sessionApi<{ integrations: Integration[] }>("/system/integrations");
      const find = (name: string) => integrations.find((i) => i.name === name)!;
      return { smtp: find("smtp"), origin: find("origin") };
    },
  });
  const [edits, setEdits] = useState<Partial<Draft>>({});
  const [own, setOwn] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; failed: boolean } | null>(null);

  // What was typed wins over what is saved, also after the saved values reload.
  const smtp = saved.data?.smtp.settings ?? {};
  const current: Draft = { ...EMPTY, publicUrl: String(saved.data?.origin.settings?.["publicUrl"] ?? window.location.origin) };
  for (const key of ["host", "port", "security", "user", "from"] as const) if (smtp[key] !== undefined) current[key] = String(smtp[key]);
  const values: Draft = { ...current, ...edits };
  const edit = (change: Partial<Draft>) => {
    setEdits((previous) => ({ ...previous, ...change }));
    setResult(null);
  };

  const run = async (work: () => Promise<string>) => {
    setBusy(true);
    setResult(null);
    try {
      setResult({ text: await work(), failed: false });
    } catch (error) {
      setResult({ text: errMsg(error), failed: true });
    } finally {
      await Promise.all([status.refetch(), saved.refetch()]);
      setBusy(false);
    }
  };
  const server = () => ({ ...values, port: Number(values.port), currentPassword: own });
  const finish = (message: string) => {
    setEdits({});
    setOwn("");
    return message;
  };

  return {
    status,
    saved,
    values,
    edit,
    own,
    setOwn,
    busy,
    result,
    test: () =>
      run(async () => {
        const { sentTo } = await sessionApi<{ sentTo: string }>("/system/integrations/smtp/test", "POST", server());
        return `${t("mailTestOk")} ${sentTo}`;
      }),
    testSaved: () =>
      run(async () => {
        const { sentTo } = await sessionApi<{ sentTo: string }>("/system/email/test", "POST");
        return `${t("mailTestOk")} ${sentTo}`;
      }),
    save: () =>
      run(async () => {
        const { origin, smtp: mail } = saved.data!;
        await sessionApi("/system/integrations/mail", "PUT", { ...server(), expectedRevision: mail.revision, expectedOriginRevision: origin.revision });
        return finish(t("mailSavedOk"));
      }),
    turnOff: () =>
      run(async () => {
        await sessionApi("/system/integrations/smtp", "PUT", { enabled: false, currentPassword: own, expectedRevision: saved.data!.smtp.revision });
        return finish(t("mailStateOff"));
      }),
    remove: () =>
      window.confirm(`${t("mailRemove")}?`) && run(async () => {
        await sessionApi("/system/integrations/smtp", "DELETE", { currentPassword: own, expectedRevision: saved.data!.smtp.revision });
        return finish(t("mailRemovedOk"));
      }),
  };
}
