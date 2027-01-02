import { Router, type IRouter } from "express";
import usesAndReviews from "./institutional/uses-and-reviews";
import treatmentsAndInsurance from "./institutional/treatments-and-insurance";
import emergencyAndReproduction from "./institutional/emergency-and-reproduction";
import shipments from "./institutional/shipments";
import claims from "./institutional/claims";

const router: IRouter = Router();

router.use(usesAndReviews);
router.use(treatmentsAndInsurance);
router.use(emergencyAndReproduction);
router.use(shipments);
router.use(claims);

export default router;
