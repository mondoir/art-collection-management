import type { ServerResponse } from "node:http";

/**
 * Write text as fast as the client reads it. Node 24 measures a chunked reply
 * in bytes but the connection below it in characters, so for text that is not
 * plain ASCII "drain" may never come and the reply would wait for ever. The
 * callback of the write itself always comes.
 */
export const textSender =
  (res: ServerResponse, signal: AbortSignal) => (text: string) => {
    signal.throwIfAborted();
    return new Promise<void>((resolve, reject) => {
      const stop = () => reject(signal.reason);
      const written = (error?: Error | null) => {
        signal.removeEventListener("abort", stop);
        if (error) reject(error);
        else resolve();
      };
      if (res.write(text, written)) resolve();
      else signal.addEventListener("abort", stop, { once: true });
    });
  };
