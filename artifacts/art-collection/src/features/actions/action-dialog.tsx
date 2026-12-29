import { say } from "@/lib/i18n/phrase";
import { useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Field } from "@/components/kit";
import { FormDialog, useFS, LocationSelect } from "@/components/record-forms/shared";
import { ArtworkSelect } from "@/features/paging/artwork-select";
import { apiJson } from "@/components/system-ops/types";
import { useToast } from "@/hooks/use-toast";

export interface ActionField {
  key: string;
  label: string;
  type?: "text" | "date" | "textarea" | "number" | "money" | "select" | "artwork" | "location";
  required?: boolean;
  options?: readonly (readonly [string, string])[];
  value?: string;
  help?: string;
  min?: string;
  max?: string;
}

/** Anything that changes a register: what it will do, what it needs, and the request. */
export interface Action {
  title: string;
  desc: string;
  submit: string;
  fields?: ActionField[];
  path: string;
  method?: "POST" | "PATCH";
  body: (values: Record<string, string>) => Record<string, unknown>;
  done: string | ((result: any) => string);
}

/** Empty optional answers are left out, so they never overwrite what is recorded. */
export const given = (values: Record<string, unknown>) => Object.fromEntries(Object.entries(values).filter(([, value]) => value !== "" && value !== undefined));

function ActionDialog({ action, onClose }: { action: Action; onClose: () => void }) {
  const fields = action.fields ?? [];
  const { f, setF, bind } = useFS(Object.fromEntries(fields.map((field) => [field.key, field.value ?? (field.type === "select" ? (field.options?.[0]?.[0] ?? "") : "")])));
  const { toast } = useToast();
  const client = useQueryClient();
  const [tried, setTried] = useState(false);
  // Pickers are not form controls, so the browser cannot insist on them.
  const empty = () => fields.find((field) => field.required && !f[field.key]?.trim());
  const missing = tried ? empty() : undefined;
  const request = useMutation({
    mutationFn: () => apiJson(action.path, { method: action.method ?? "PATCH", body: JSON.stringify(action.body(f)) }),
    onSuccess: async (result) => {
      toast({ title: typeof action.done === "string" ? action.done : action.done(result) });
      onClose();
      await client.invalidateQueries();
    },
  });
  const set = (key: string) => (value: string) => setF((p) => ({ ...p, [key]: value }));
  const control = (field: ActionField): ReactNode => {
    const props = { ...bind(field.key), required: field.required };
    if (field.type === "artwork") return <ArtworkSelect value={f[field.key] ?? ""} onChange={set(field.key)} />;
    if (field.type === "location") return <LocationSelect value={f[field.key] ?? ""} onChange={set(field.key)} blank={say("No specific location")} />;
    if (field.type === "textarea") return <textarea {...props} />;
    if (field.type === "select")
      return (
        <select {...props}>
          {field.options?.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      );
    // Text, so that no browser rule rounds or refuses the decimals of a currency.
    if (field.type === "money") return <input {...props} type="text" inputMode="decimal" dir="ltr" />;
    return <input {...props} type={field.type ?? "text"} inputMode={field.type === "number" ? "decimal" : undefined} min={field.min} max={field.max} />;
  };
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      eyebrow={say("Register action")}
      title={action.title}
      desc={action.desc}
      submitLabel={action.submit}
      pending={request.isPending}
      error={missing ? new Error(say("{label} is required.", { label: missing.label })) : request.error}
      onSubmit={() => {
        setTried(true);
        if (!empty()) request.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {fields.map((field) => (
          <Field key={field.key} label={`${field.label}${field.required ? "" : " (optional)"}`} help={field.help} className={field.type === "textarea" || field.type === "artwork" ? "sm:col-span-2" : undefined}>
            {control(field) as any}
          </Field>
        ))}
      </div>
    </FormDialog>
  );
}

export function useAction() {
  const [action, setAction] = useState<Action | null>(null);
  return { ask: setAction, dialog: action && <ActionDialog action={action} onClose={() => setAction(null)} /> };
}
