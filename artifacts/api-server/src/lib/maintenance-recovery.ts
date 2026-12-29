import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { rm } from "node:fs/promises";
import path from "node:path";
import { recoverCollection } from "@workspace/db";
import { MEDIA_DIR, DOCS_DIR } from "./backup-paths";
import { logger } from "./logger";

// PostgreSQL, not a possibly interrupted journal write, decides the outcome.
// Never remove committed media or reuse an abandoned generation.
export function reconcileRestore() {
  return recoverCollection(async ({ owner, phase, files }) => {
    if (!owner || !/^[a-f0-9]{32}$/.test(owner))
      throw new Error("Invalid restore generation");
    const generation = owner.slice(0, 12);
    if (phase === "committed") {
      if (!files || typeof files !== "object" || Array.isArray(files))
        throw new Error("Missing recovery manifest");
      for (const [key, digest] of Object.entries(files)) {
        const [bucket, name, ...extra] = key.split("/");
        const root =
          bucket === "media"
            ? MEDIA_DIR
            : bucket === "documents"
              ? DOCS_DIR
              : null;
        if (
          !root ||
          !name ||
          extra.length ||
          !name.startsWith(`gen-${generation}-`) ||
          path.basename(name) !== name
        )
          throw new Error("Unexpected generation path");
        const hash = createHash("sha256");
        for await (const chunk of createReadStream(path.join(root, name)))
          hash.update(chunk);
        if (hash.digest("hex") !== digest)
          throw new Error(
            "Restored file inconsistent. Keep maintenance active for operator recovery.",
          );
      }
    }
    // Uncommitted files remain unreferenced for later operator inspection.
    await rm(
      path.join(path.dirname(MEDIA_DIR), `.restore-journal-${generation}.json`),
      { force: true },
    );
    logger.warn(
      { phase, generation },
      "Reconciled interrupted collection restore",
    );
  });
}
