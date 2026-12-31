import { useRef, useState, type FormEvent } from "react";
import { Camera, CameraOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { say } from "@/lib/i18n/phrase";
import { CameraReader } from "./camera";

/** One place for every way of reading a code: hand scanner, keyboard or camera. */
export function Scanner({ onCode, autoFocus = false }: { onCode: (text: string) => void; autoFocus?: boolean }) {
  const [text, setText] = useState("");
  const [camera, setCamera] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (!text.trim()) return;
    onCode(text.trim());
    setText("");
    input.current?.focus();
  };
  return (
    <div className="space-y-3">
      {/* Not a <form>: the scanner is also used inside other forms. Hand scanners end with Enter. */}
      <div className="flex flex-wrap gap-2">
        <input ref={input} className="inp min-h-11 min-w-[12rem] max-w-sm flex-1" value={text} autoFocus={autoFocus} autoComplete="off" dir="ltr"
          aria-label={say("Scanned or typed number")} placeholder={say("Scan or type a number")}
          onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && submit(e)} data-testid="input-scan" />
        <Button type="button" className="min-h-11" onClick={() => submit()} data-testid="button-scan-find">{say("Find")}</Button>
        <Button type="button" variant="outline" className="min-h-11" aria-pressed={camera} onClick={() => setCamera((on) => !on)} data-testid="button-camera">
          {camera ? <CameraOff className="me-1.5 h-4 w-4" /> : <Camera className="me-1.5 h-4 w-4" />}
          {camera ? say("Close camera") : say("Use camera")}
        </Button>
      </div>
      {camera && <CameraReader onCode={onCode} />}
    </div>
  );
}
