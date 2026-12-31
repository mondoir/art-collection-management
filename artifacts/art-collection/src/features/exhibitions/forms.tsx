import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useListLocations } from "@workspace/api-client-react";
import { Field } from "@/components/kit";
import { FormDialog, useFS } from "@/components/record-forms/shared";
import { useToast } from "@/hooks/use-toast";
import { say } from "@/lib/i18n/phrase";
import { createExhibition, saveVenue, updateExhibition, type Exhibition, type Venue } from "./api";

/** Records an exhibition, or corrects one. */
export function ExhibitionForm({ record, onClose, onSaved }: { record?: Exhibition; onClose: () => void; onSaved: (saved: Exhibition) => void }) {
  const { f, bind } = useFS({ title: record?.title ?? "", organiser: record?.organiser ?? "", summary: record?.summary ?? "" });
  const [cancelled, setCancelled] = useState(record?.cancelled ?? false);
  const { toast } = useToast();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => (record ? updateExhibition(record.id, { ...f, cancelled, expectedUpdatedAt: record.updatedAt }) : createExhibition(f)),
    onSuccess: async (saved) => {
      await client.invalidateQueries({ queryKey: ["exhibitions"] });
      toast({ title: say("Record saved") });
      onSaved(saved);
    },
  });
  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} eyebrow={say("Exhibitions")} title={record ? say("Edit exhibition") : say("New exhibition")}
      onSubmit={() => save.mutate()} pending={save.isPending} submitLabel={say("Save")} error={save.error}>
      <Field label={say("Exhibition title")}><input {...bind("title")} required maxLength={300} /></Field>
      <Field label={say("Organiser")}><input {...bind("organiser")} maxLength={300} /></Field>
      <Field label={say("Summary")}><textarea {...bind("summary")} rows={4} maxLength={4000} /></Field>
      {record && (
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={cancelled} onChange={(e) => setCancelled(e.target.checked)} />
          {say("This exhibition was cancelled")}
        </label>
      )}
    </FormDialog>
  );
}

export function VenueForm({ exhibitionId, venue, onClose }: { exhibitionId: number; venue?: Venue; onClose: () => void }) {
  const { f, bind } = useFS({
    name: venue?.name ?? "", city: venue?.city ?? "", locationId: venue?.locationId ? String(venue.locationId) : "",
    opensOn: venue?.opensOn ?? "", closesOn: venue?.closesOn ?? "",
  });
  const places = useListLocations();
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: () => saveVenue(exhibitionId, venue?.id, f),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: ["exhibitions"] });
      onClose();
    },
  });
  return (
    <FormDialog open onOpenChange={(open) => !open && onClose()} eyebrow={say("Exhibitions")} title={venue ? say("Edit venue") : say("Add venue")}
      onSubmit={() => save.mutate()} pending={save.isPending} submitLabel={say("Save")} error={save.error}>
      <Field label={say("Venue name")}><input {...bind("name")} required maxLength={300} /></Field>
      <Field label={say("City")}><input {...bind("city")} maxLength={200} /></Field>
      <Field label={say("Our location, if it is on our premises")}>
        <select {...bind("locationId")}>
          <option value="">{say("Elsewhere")}</option>
          {places.data?.map((place) => <option key={place.id} value={place.id}>{place.name}</option>)}
        </select>
      </Field>
      <Field label={say("Opens")}><input {...bind("opensOn")} type="date" /></Field>
      <Field label={say("Closes")}><input {...bind("closesOn")} type="date" min={f.opensOn || undefined} /></Field>
    </FormDialog>
  );
}
