const router = require("express").Router();

const { verifyToken } = require("../middlewares/auth.middlewares");
const { deleteLog, getLog, upsertLog } = require("../services/logs.service");

function getBody(body) {
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

function handleRouteError(error, res, next) {
  if (error?.status) {
    res.status(error.status).json({ message: error.message });
    return;
  }

  next(error);
}

router.use(verifyToken);

router.get("/:concertId", async (req, res, next) => {
  try {
    const result = await getLog({
      userId: req.payload._id,
      requestedConcertId: req.params.concertId,
    });

    res.status(200).json(result);
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.post("/", async (req, res, next) => {
  try {
    const body = getBody(req.body);
    const result = await upsertLog({
      userId: req.payload._id,
      concertId: body?.concertId,
      body,
      mode: "post",
    });

    res.status(result.created ? 201 : 200).json(result);
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.patch("/:concertId", async (req, res, next) => {
  try {
    const body = getBody(req.body);
    const result = await upsertLog({
      userId: req.payload._id,
      concertId: req.params.concertId,
      body,
      mode: "patch",
    });

    res.status(200).json(result);
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

router.delete("/:concertId", async (req, res, next) => {
  try {
    const result = await deleteLog({
      userId: req.payload._id,
      requestedConcertId: req.params.concertId,
    });

    res.status(200).json(result);
  } catch (error) {
    handleRouteError(error, res, next);
  }
});

module.exports = router;
