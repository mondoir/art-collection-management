import { Router, type IRouter } from "express";
import acquisitions from "./registrar/acquisitions";
import locationAudits from "./registrar/location-audits";
import plansIncidentsChecklists from "./registrar/plans-incidents-checklists";

const router: IRouter = Router();

router.use(acquisitions);
router.use(locationAudits);
router.use(plansIncidentsChecklists);

export default router;
