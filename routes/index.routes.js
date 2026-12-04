const router = require("express").Router();

// ℹ️ Organize and connect all your route files here.

const authRouter = require("./auth.routes");
router.use("/auth", authRouter);

const userRouter = require("./users.routes");
router.use("/users", userRouter);

const concertsRouter = require("./concerts.routes");
router.use("/concerts", concertsRouter);

const logsRouter = require("./logs.routes");
router.use("/logs", logsRouter);

const activityRouter = require("./activity.routes");
router.use("/activity", activityRouter);

const recommendationsRouter = require("./recommendations.routes");
router.use("/recommendations", recommendationsRouter);

module.exports = router;
