import { useEffect, useRef, useState } from "react";
import { say } from "@/lib/i18n/phrase";

/** The decoder misses some clear codes at one size, so frames are tried in turn at these. */
const SCALES = [1, 0.6, 0.4] as const;

/** Reads codes from the camera. The decoder is loaded only when the camera is opened. */
export function CameraReader({ onCode }: { onCode: (text: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const read = useRef(onCode);
  read.current = onCode;
  useEffect(() => {
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    let closed = false;
    const stop = () => {
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
    // The same label stays in front of the camera for many frames: report it once.
    let last = { text: "", at: 0 };
    void (async () => {
      try {
        const { BrowserMultiFormatReader } = await import("@zxing/browser");
        if (closed) return;
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" } });
        const view = video.current;
        if (closed || !view) return stop();
        view.srcObject = stream;
        await view.play();
        const reader = new BrowserMultiFormatReader();
        const canvas = document.createElement("canvas");
        const context = canvas.getContext("2d", { willReadFrequently: true });
        if (!context) throw new Error("no canvas");
        let frame = 0;
        const look = () => {
          if (closed) return;
          if (view.videoWidth) {
            const scale = SCALES[frame++ % SCALES.length]!;
            canvas.width = Math.round(view.videoWidth * scale);
            canvas.height = Math.round(view.videoHeight * scale);
            context.drawImage(view, 0, 0, canvas.width, canvas.height);
            let text = "";
            try {
              text = reader.decodeFromCanvas(canvas).getText();
            } catch {
              // No code in this frame: the usual case.
            }
            if (text) {
              const now = Date.now();
              if (text !== last.text || now - last.at > 3000) read.current(text);
              last = { text, at: now };
            }
          }
          timer = window.setTimeout(look, 120);
        };
        look();
      } catch {
        stop();
        if (!closed) setFailed(true);
      }
    })();
    return () => {
      closed = true;
      stop();
    };
  }, []);
  if (failed)
    return <p role="alert" className="text-sm text-destructive">{say("The camera could not be opened. Allow camera access, and use a secure (https) address. You can also type the number or use a hand scanner.")}</p>;
  return <video ref={video} muted playsInline aria-label={say("Camera view")} className="aspect-video w-full max-w-md rounded border border-border bg-black object-cover" data-testid="video-scanner" />;
}
