import vaultRouter from "./document-review";
import reviewRouter from "./publication-review";
import { Router, type IRouter } from "express";
import instanceInfoRouter, { systemExportRouter } from "./instance-info";
import sessionsRouter from "./sessions";
import networkRouter from "./network";
import emailRouter from "./email";
import invalidDatesRouter from "./invalid-dates";
import { inZone } from "../lib/calendar-date";
import { ensureSettingsRow } from "./settings";
import passwordRecoveryRouter from "./password-recovery";
import settingsRouter from "./settings";
import translationsRouter from "./translations";
import { authPublicRouter, usersAdminRouter } from "./users";
import { publishingPublicRouter, publishingAdminRouter } from "./publishing";
import mediaRouter from "./media";
import dashboardRouter from "./dashboard";
import artworksRouter from "./artworks";
import ledgersRouter from "./ledgers";
import locationsRouter from "./locations";
import proceduresRouter from "./procedures";
import registrarWorkflowsRouter from "./registrar-workflows";
import institutionalModulesRouter from "./institutional-modules";
import insuranceAmendmentsRouter from "./insurance-amendments";
import migrationsRouter from "./migrations";
import systemOpsRouter from "./system-ops";
import intakeRouter from "./intake";
import integrationsRouter from "./integrations";
import { requireAuth, requireCsrf, requirePasswordCurrent } from "../lib/auth";

// Shared by both editions. The public surface is explicitly tested and closed to new routes by default.
export const publicRouter: IRouter = Router();
publicRouter.use(authPublicRouter);
publicRouter.use(passwordRecoveryRouter);
publicRouter.use(publishingPublicRouter);
publicRouter.use(instanceInfoRouter);

// 3. Deny-by-default authenticated + CSRF-protected collection APIs (C1, C4, H3)
export const protectedRouter: IRouter = Router();
protectedRouter.use(requireAuth);
protectedRouter.use(requireCsrf);
protectedRouter.use(requirePasswordCurrent);
// "Today" in dates and date limits is the organisation's day, not the server's.
protectedRouter.use((_req, _res, next) => {
  ensureSettingsRow().then((settings) => inZone(settings.timezone, next), next);
});

protectedRouter.use(settingsRouter);
protectedRouter.use(translationsRouter);
protectedRouter.use(sessionsRouter);
protectedRouter.use(networkRouter);
protectedRouter.use(emailRouter);
protectedRouter.use(invalidDatesRouter);
protectedRouter.use(usersAdminRouter);
protectedRouter.use(publishingAdminRouter);
protectedRouter.use(reviewRouter);
protectedRouter.use(vaultRouter);
protectedRouter.use(mediaRouter);
protectedRouter.use(dashboardRouter);
protectedRouter.use(artworksRouter);
protectedRouter.use(ledgersRouter);
protectedRouter.use(locationsRouter);
protectedRouter.use(proceduresRouter);
protectedRouter.use(registrarWorkflowsRouter);
protectedRouter.use(institutionalModulesRouter);
protectedRouter.use(insuranceAmendmentsRouter);
protectedRouter.use(migrationsRouter);
protectedRouter.use(systemOpsRouter);
protectedRouter.use(intakeRouter);
protectedRouter.use(integrationsRouter);
protectedRouter.use(systemExportRouter);
