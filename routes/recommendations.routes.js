const router = require("express").Router();

const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const {
  getTodayRecommendation,
} = require("../services/recommendation.service");
const { toPublicConcert } = require("../utils/public-concert");

router.get("/today", async (req, res, next) => {
  try {
    const recommendation = await getTodayRecommendation();
    const [watchedCount, likedCount, reviewCount] = await Promise.all([
      Log.countDocuments({
        concert: recommendation.concert._id,
        watchedAt: { $ne: null },
      }),
      Log.countDocuments({
        concert: recommendation.concert._id,
        likedAt: { $exists: true, $ne: null },
      }),
      Review.countDocuments({ concert: recommendation.concert._id }),
    ]);

    res.json({
      dateKey: recommendation.dateKey,
      concert: toPublicConcert(recommendation.concert, req),
      stats: { watchedCount, likedCount, reviewCount },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
