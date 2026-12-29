import { Router, type IRouter } from "express";
import evidenceRouter from "./receipt-evidence";
import entryExits from "./procedures/entry-exits";
import conditionReports from "./procedures/condition-reports";
import loans from "./procedures/loans";
import loanUpdate from "./procedures/loan-update";
import valuations from "./procedures/valuations";
import counterparties from "./counterparties";
import receiptLinks from "./receipt-links";

const router: IRouter = Router();

router.use(evidenceRouter);
router.use(entryExits);
router.use(conditionReports);
router.use(loans);
router.use(loanUpdate);
router.use(valuations);
router.use(counterparties);
router.use(receiptLinks);

export default router;
