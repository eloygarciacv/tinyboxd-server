const router = require("express").Router();
const { Types } = require("mongoose");

const Activity = require("../models/Activity.model");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const CURSOR_LENGTH = 18;
const TOKEN_ENCODING = "base64url";

function parseLimit(value) {
  if (value === undefined) {
    return DEFAULT_LIMIT;
  }

  if (!/^\d+$/.test(value)) {
    return null;
  }

  const limit = Number(value);
  if (!Number.isSafeInteger(limit) || limit < 1) {
    return null;
  }

  return Math.min(limit, MAX_LIMIT);
}

function encodeCursor(activity) {
  const token = Buffer.alloc(CURSOR_LENGTH);
  token.writeUIntBE(new Date(activity.createdAt).getTime(), 0, 6);
  Buffer.from(activity._id.toString(), "hex").copy(token, 6);
  return token.toString(TOKEN_ENCODING);
}

function decodeCursor(value) {
  try {
    const token = Buffer.from(value, TOKEN_ENCODING);
    if (token.length !== CURSOR_LENGTH) {
      return null;
    }

    const createdAt = new Date(token.readUIntBE(0, 6));
    if (Number.isNaN(createdAt.getTime())) {
      return null;
    }

    return {
      createdAt,
      id: new Types.ObjectId(token.subarray(6)),
    };
  } catch (error) {
    return null;
  }
}

function getCursorFilter(cursor) {
  if (!cursor) {
    return {};
  }

  return {
    $or: [
      { createdAt: { $lt: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { $lt: cursor.id } },
    ],
  };
}

function toPublicActivity(activity) {
  return {
    id: activity._id,
    type: activity.type,
    createdAt: activity.createdAt,
    actor: activity.actor
      ? {
          username: activity.actor.username || "Unknown user",
          avatar: activity.actor.avatar || null,
        }
      : null,
    concert: activity.concert
      ? {
          concertId: activity.concert.concertId,
          artist: activity.concert.artist,
          slug: activity.concert.slug,
        }
      : null,
    review: activity.review
      ? {
          id: activity.review._id,
          text: activity.review.text ?? null,
          rating: activity.review.rating ?? null,
          createdAt: activity.review.createdAt,
        }
      : null,
  };
}

router.get("/", async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit);
    if (limit === null) {
      res.status(400).json({ message: "limit must be a positive integer." });
      return;
    }

    let cursor = null;
    if (req.query.cursor !== undefined) {
      cursor = decodeCursor(req.query.cursor);
      if (!cursor) {
        res.status(400).json({ message: "cursor is invalid." });
        return;
      }
    }

    const activities = await Activity.find(getCursorFilter(cursor))
      .select("actor type concert review createdAt")
      .populate("actor", "username avatar")
      .populate("concert", "concertId artist slug")
      .populate("review", "text rating createdAt")
      .sort({ createdAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = activities.length > limit;
    const items = hasMore ? activities.slice(0, limit) : activities;

    res.json({
      items: items.map(toPublicActivity),
      nextCursor: hasMore ? encodeCursor(items[items.length - 1]) : null,
      hasMore,
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
