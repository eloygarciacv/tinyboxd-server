const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const { removeActivities, syncActivities } = require("./activity.service");

class LogServiceError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "LogServiceError";
    this.status = status;
  }
}

function hasOwn(object, property) {
  return Object.prototype.hasOwnProperty.call(object, property);
}

function assertPlainObject(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new LogServiceError(400, "Request body must be an object.");
  }
}

function parseConcertId(value) {
  const stringValue = String(value ?? "");

  if (!/^\d+$/.test(stringValue)) {
    throw new LogServiceError(400, "concertId must be a positive integer.");
  }

  const concertId = Number(stringValue);
  if (!Number.isSafeInteger(concertId) || concertId < 1) {
    throw new LogServiceError(400, "concertId must be a positive integer.");
  }

  return concertId;
}

function parseDate(value, fieldName) {
  if (value === null || value === "" || value === undefined) {
    throw new LogServiceError(400, `${fieldName} must be a valid date.`);
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new LogServiceError(400, `${fieldName} must be a valid date.`);
  }

  return date;
}

function parseReviewInput(body) {
  const hasReviewFields = hasOwn(body, "text") || hasOwn(body, "rating");
  if (!hasReviewFields) {
    return null;
  }

  let text;
  if (body.text !== undefined && body.text !== null) {
    if (typeof body.text !== "string") {
      throw new LogServiceError(400, "Review text must be a string.");
    }

    text = body.text.trim() || undefined;
  }

  let rating;
  if (body.rating !== undefined && body.rating !== null) {
    if (
      typeof body.rating !== "number" ||
      !Number.isInteger(body.rating) ||
      body.rating < 1 ||
      body.rating > 5
    ) {
      throw new LogServiceError(
        400,
        "Review rating must be an integer from 1 to 5.",
      );
    }

    rating = body.rating;
  }

  if (!text && rating === undefined) {
    throw new LogServiceError(400, "Review must include text or a rating.");
  }

  return { text, rating };
}

function assertNoClientIdentity(body) {
  if (["user", "author", "owner"].some((field) => hasOwn(body, field))) {
    throw new LogServiceError(
      400,
      "User identity is taken from the authentication token.",
    );
  }
}

function assertUserId(userId) {
  if (!Types.ObjectId.isValid(userId)) {
    throw new LogServiceError(401, "The authenticated user is invalid.");
  }

  return new Types.ObjectId(userId);
}

async function findConcert(concertId) {
  const concert = await Concert.findOne({ concertId })
    .select("_id concertId")
    .lean();

  if (!concert) {
    throw new LogServiceError(404, "Concert not found.");
  }

  return concert;
}

function toLogResponse(log, concertId) {
  return {
    id: log._id,
    concertId,
    watchedAt: log.watchedAt,
    likedAt: log.likedAt || null,
  };
}

function toReviewResponse(review, concertId) {
  if (!review) {
    return null;
  }

  return {
    id: review._id,
    concertId,
    text: review.text ?? null,
    rating: review.rating ?? null,
    createdAt: review.createdAt,
    updatedAt: review.updatedAt,
  };
}

async function saveLog({ user, concert, body, mode }) {
  const existingLog = await Log.findOne({ user, concert: concert._id });
  const watchedAt = hasOwn(body, "watchedAt")
    ? parseDate(body.watchedAt, "watchedAt")
    : existingLog?.watchedAt || new Date();

  let likedAt = existingLog?.likedAt || null;
  if (hasOwn(body, "liked")) {
    if (typeof body.liked !== "boolean") {
      throw new LogServiceError(400, "liked must be a boolean.");
    }

    likedAt = body.liked ? new Date() : null;
  } else if (mode === "post" && !existingLog) {
    likedAt = null;
  }

  if (existingLog) {
    existingLog.watchedAt = watchedAt;
    existingLog.likedAt = likedAt;
    await existingLog.save();
    return { log: existingLog, created: false };
  }

  try {
    const log = await Log.create({
      user,
      concert: concert._id,
      watchedAt,
      likedAt,
    });
    return { log, created: true };
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }

    const concurrentLog = await Log.findOne({ user, concert: concert._id });
    if (!concurrentLog) {
      throw error;
    }

    concurrentLog.watchedAt = watchedAt;
    concurrentLog.likedAt = likedAt;
    await concurrentLog.save();
    return { log: concurrentLog, created: false };
  }
}

async function saveReview({ user, concert, reviewInput, removeReview }) {
  const existingReview = await Review.findOne({
    author: user,
    concert: concert._id,
  });

  if (removeReview) {
    if (existingReview) {
      await Review.deleteOne({ _id: existingReview._id });
    }
    return null;
  }

  if (!reviewInput) {
    return existingReview;
  }

  const reviewData = {
    text: reviewInput.text,
    rating: reviewInput.rating,
  };

  if (existingReview) {
    existingReview.text = reviewData.text;
    existingReview.rating = reviewData.rating;
    await existingReview.save();
    return existingReview;
  }

  try {
    return await Review.create({
      author: user,
      concert: concert._id,
      ...reviewData,
    });
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }

    const concurrentReview = await Review.findOne({
      author: user,
      concert: concert._id,
    });
    if (!concurrentReview) {
      throw error;
    }

    concurrentReview.text = reviewData.text;
    concurrentReview.rating = reviewData.rating;
    await concurrentReview.save();
    return concurrentReview;
  }
}

async function upsertLog({
  userId,
  concertId: requestedConcertId,
  body,
  mode,
}) {
  assertPlainObject(body);
  assertNoClientIdentity(body);

  const user = assertUserId(userId);
  const concertId = parseConcertId(requestedConcertId);
  const concert = await findConcert(concertId);

  if (hasOwn(body, "removeReview") && typeof body.removeReview !== "boolean") {
    throw new LogServiceError(400, "removeReview must be a boolean.");
  }

  if (body.removeReview && (hasOwn(body, "text") || hasOwn(body, "rating"))) {
    throw new LogServiceError(
      400,
      "removeReview cannot be combined with review content.",
    );
  }

  const reviewInput = body.removeReview ? null : parseReviewInput(body);
  const { log, created } = await saveLog({
    user,
    concert,
    body,
    mode,
  });
  const review = await saveReview({
    user,
    concert,
    reviewInput,
    removeReview: body.removeReview === true,
  });
  await syncActivities({
    actor: user,
    concert: concert._id,
    log,
    review,
  });

  return {
    created,
    log: toLogResponse(log, concertId),
    review: toReviewResponse(review, concertId),
  };
}

async function deleteLog({ userId, requestedConcertId }) {
  const user = assertUserId(userId);
  const concertId = parseConcertId(requestedConcertId);
  const concert = await findConcert(concertId);

  const [logResult, reviewResult] = await Promise.all([
    Log.deleteOne({ user, concert: concert._id }),
    Review.deleteOne({ author: user, concert: concert._id }),
  ]);
  await removeActivities({ actor: user, concert: concert._id });

  return {
    concertId,
    deleted: Boolean(logResult.deletedCount || reviewResult.deletedCount),
  };
}

async function getLog({ userId, requestedConcertId }) {
  const user = assertUserId(userId);
  const concertId = parseConcertId(requestedConcertId);
  const concert = await findConcert(concertId);

  const [log, review] = await Promise.all([
    Log.findOne({ user, concert: concert._id }),
    Review.findOne({ author: user, concert: concert._id }),
  ]);

  return {
    concertId,
    log: log ? toLogResponse(log, concertId) : null,
    review: toReviewResponse(review, concertId),
  };
}

module.exports = {
  LogServiceError,
  deleteLog,
  getLog,
  upsertLog,
};
