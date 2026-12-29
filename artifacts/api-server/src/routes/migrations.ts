import { Router, type IRouter } from "express";
import intake from "./migrations/intake";
import commit from "./migrations/commit";
import rollback from "./migrations/rollback";

const router: IRouter = Router();

router.use(intake);
router.use(commit);
router.use(rollback);

export default router;
