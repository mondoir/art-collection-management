import { Router, type IRouter } from "express";
import usesAndReviews from "./institutional/uses-and-reviews";
import treatmentsAndInsurance from "./institutional/treatments-and-insurance";
import emergencyAndReproduction from "./institutional/emergency-and-reproduction";

const router: IRouter = Router();

router.use(usesAndReviews);
router.use(treatmentsAndInsurance);
router.use(emergencyAndReproduction);

export default router;
