const { randomInt } = require("node:crypto");

const Concert = require("../models/Concert.model");
const DailyRecommendation = require("../models/DailyRecommendation.model");
const { TIMEZONE, getDateKey } = require("../utils/date-key");

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

async function findStoredRecommendation(dateKey) {
  return DailyRecommendation.findOne({ dateKey }).lean();
}

async function findRecommendationConcert(recommendation) {
  if (!recommendation) return null;
  return Concert.findOne({ _id: recommendation.concert }).lean();
}

async function getTodayRecommendation(now = new Date()) {
  const dateKey = getDateKey(now);
  const storedRecommendation = await findStoredRecommendation(dateKey);
  const storedConcert = await findRecommendationConcert(storedRecommendation);

  if (storedConcert) {
    return { dateKey, concert: storedConcert };
  }

  const eligibleConcerts = await Concert.find({
    "youtube.viewCount": { $lt: 1000000 },
  }).lean();

  if (!eligibleConcerts.length) {
    const error = new Error("No eligible concert is available today.");
    error.status = 404;
    throw error;
  }

  const candidate = eligibleConcerts[randomInt(eligibleConcerts.length)];

  try {
    await DailyRecommendation.create({
      dateKey,
      timezone: TIMEZONE,
      concert: candidate._id,
    });
    return { dateKey, concert: candidate };
  } catch (error) {
    if (!isDuplicateKeyError(error)) throw error;

    const racedRecommendation = await findStoredRecommendation(dateKey);
    const racedConcert = await findRecommendationConcert(racedRecommendation);
    if (racedConcert) {
      return { dateKey, concert: racedConcert };
    }

    throw error;
  }
}

module.exports = { getTodayRecommendation };
