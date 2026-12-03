const router = require("express").Router();
const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");

const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const PAGE_TOKEN_ENCODING = "base64url";
const PAGE_TOKEN_LENGTH = 18;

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

function escapeRegex(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function encodePageToken(concert) {
  const token = Buffer.alloc(PAGE_TOKEN_LENGTH);
  token.writeUIntBE(new Date(concert.publishedAt).getTime(), 0, 6);
  Buffer.from(concert._id.toString(), "hex").copy(token, 6);

  return token.toString(PAGE_TOKEN_ENCODING);
}

function decodePageToken(value) {
  try {
    const token = Buffer.from(value, PAGE_TOKEN_ENCODING);

    if (token.length !== PAGE_TOKEN_LENGTH) {
      return null;
    }

    return {
      publishedAt: new Date(token.readUIntBE(0, 6)),
      id: new Types.ObjectId(token.subarray(6)),
    };
  } catch (error) {
    return null;
  }
}

function parseConcertId(value) {
  if (!/^\d+$/.test(value)) {
    return null;
  }

  const concertId = Number(value);
  if (!Number.isSafeInteger(concertId) || concertId < 1) {
    return null;
  }

  return concertId;
}

function publicConcertFields() {
  return "concertId artist slug description publishedAt thumbnailUrl youtube.videoId youtube.viewCount youtube.likeCount";
}

function toPublicConcert(concert) {
  const { _id, youtube, ...publicConcert } = concert;

  return {
    ...publicConcert,
    youtube: youtube
      ? {
          videoId: youtube.videoId,
          viewCount: youtube.viewCount,
          likeCount: youtube.likeCount,
        }
      : undefined,
  };
}

router.get("/", async (req, res, next) => {
  try {
    const limit = parseLimit(req.query.limit);
    if (limit === null) {
      res.status(400).json({
        message: `limit must be a positive integer no greater than ${MAX_LIMIT}.`,
      });
      return;
    }

    if (req.query.cursor !== undefined) {
      res.status(400).json({ message: "Use page for pagination." });
      return;
    }

    const filter = {};
    const search =
      typeof req.query.search === "string" ? req.query.search.trim() : "";

    if (search) {
      filter.artist = { $regex: escapeRegex(search), $options: "i" };
    }

    if (req.query.page !== undefined) {
      const pageToken = decodePageToken(req.query.page);
      if (!pageToken) {
        res.status(400).json({ message: "page token is invalid." });
        return;
      }

      filter.$or = [
        { publishedAt: { $lt: pageToken.publishedAt } },
        { publishedAt: pageToken.publishedAt, _id: { $lt: pageToken.id } },
      ];
    }

    const concerts = await Concert.find(filter)
      .select(publicConcertFields())
      .sort({ publishedAt: -1, _id: -1 })
      .limit(limit + 1)
      .lean();

    const hasMore = concerts.length > limit;
    const items = hasMore ? concerts.slice(0, limit) : concerts;

    res.json({
      items: items.map(toPublicConcert),
      nextPageToken: hasMore ? encodePageToken(items[items.length - 1]) : null,
      hasMore,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:concertId", async (req, res, next) => {
  try {
    const concertId = parseConcertId(req.params.concertId);
    if (concertId === null) {
      res
        .status(400)
        .json({ message: "concertId must be a positive integer." });
      return;
    }

    const concert = await Concert.findOne({ concertId })
      .select(publicConcertFields())
      .lean();

    if (!concert) {
      res.status(404).json({ message: "Concert not found." });
      return;
    }

    const [watchedCount, likedCount, reviewCount] = await Promise.all([
      Log.countDocuments({ concert: concert._id, watchedAt: { $ne: null } }),
      Log.countDocuments({
        concert: concert._id,
        likedAt: { $exists: true, $ne: null },
      }),
      Review.countDocuments({ concert: concert._id }),
    ]);

    res.json({
      concert: toPublicConcert(concert),
      stats: { watchedCount, likedCount, reviewCount },
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
