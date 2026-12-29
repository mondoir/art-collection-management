import type { Request } from "express";
import { sessionGeneration } from "@workspace/db";
import type { UploadOwner } from "./backup-uploads";

/** Read while the request still holds the collection. */
export const uploadOwner = (req: Request): UploadOwner => ({ identity: req.operator!.user.identity, generation: sessionGeneration() });
