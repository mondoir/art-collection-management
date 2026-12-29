import { Router, type IRouter } from "express";
import { publicRouter, protectedRouter } from './collection';
const router: IRouter = Router();
router.use(publicRouter);
router.use(protectedRouter);

export default router;
