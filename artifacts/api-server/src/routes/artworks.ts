import { Router, type IRouter } from "express";
import disposalRouter from "./disposal";
import read from "./artworks/read";
import create from "./artworks/create";
import update from "./artworks/update";
import lifecycle from "./artworks/lifecycle";

const router: IRouter = Router();

router.use(disposalRouter);
router.use(read);
router.use(create);
router.use(update);
router.use(lifecycle);

export default router;
