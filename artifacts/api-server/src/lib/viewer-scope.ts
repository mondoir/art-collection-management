// A Viewer reads the catalogue. Where things are kept, what has gone wrong and
// how to rescue them are for staff.
import type { Request, RequestHandler } from "express";

export const isViewer = (req: Request) => req.operator?.user.role === "viewer";

export const staffOnly: RequestHandler = (req, res, next) => {
  if (!isViewer(req)) return next();
  res.status(403).json({ error: "Your role does not include this information.", code: "FORBIDDEN" });
};

/** A place keeps its code, name and kind, which the catalogue needs. */
export const placeForViewer = <T extends object>(place: T) => ({
  ...place,
  building: "", floor: null, room: null, storageUnit: null, securityTier: "",
  temperatureTargetC: null, humidityTargetPct: null, notes: null,
});
