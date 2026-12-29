import { createHash } from "node:crypto";
import type { openBackup } from "./backup-publication";
import { beginUpload, dropUpload, PART_LIMIT, receivePart, type UploadOwner } from "./backup-uploads";
import { UploadProblem } from "./backup-upload-lock";

/** Copies a listed backup into the upload area and checks its recorded digest on the way. */
export async function stageBackup(owner: UploadOwner, { row, file }: NonNullable<Awaited<ReturnType<typeof openBackup>>>) {
  try {
    const { id } = await beginUpload(owner, row.byteSize);
    const hash = createHash("sha256");
    for (let offset = 0; offset < row.byteSize; offset += PART_LIMIT) {
      const length = Math.min(PART_LIMIT, row.byteSize - offset);
      const part = (async function* () {
        for await (const chunk of file.createReadStream({ start: offset, end: offset + length - 1, autoClose: false })) {
          hash.update(chunk as Buffer);
          yield chunk as Buffer;
        }
      })();
      await receivePart(owner, id, offset, part, length);
    }
    if (hash.digest("hex") !== row.checksumSha256) {
      await dropUpload(owner, id);
      throw new UploadProblem(409, "The stored backup no longer matches its recorded checksum.");
    }
    return { uploadId: id, size: row.byteSize, filename: row.filename };
  } finally {
    await file.close();
  }
}
