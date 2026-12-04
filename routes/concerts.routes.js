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

function getThumbnailProxyUrl(req, concertId) {
  return `${req.protocol}://${req.get("host")}/api/concerts/${concertId}/thumbnail`;
}

function toPublicConcert(concert, req) {
  const { _id, youtube, ...publicConcert } = concert;
  delete publicConcert.thumbnailUrl;

  return {
    ...publicConcert,
    thumbnailUrl: getThumbnailProxyUrl(req, concert.concertId),
    youtube: youtube
      ? {
          videoId: youtube.videoId,
          viewCount: youtube.viewCount,
          likeCount: youtube.likeCount,
        }
      : undefined,
  };
}

function toPublicReview(review) {
  return {
    reviewId: review._id,
    author: review.author?.username || "Unknown user",
    text: review.text,
    rating: review.rating ?? null,
    likesCount: review.likesCount,
    createdAt: review.createdAt,
  };
}

function getReviewPreview(concertId) {
  return Review.aggregate([
    {
      $match: {
        concert: concertId,
        text: { $exists: true, $ne: "" },
      },
    },
    {
      $lookup: {
        from: "reviewLikes",
        localField: "_id",
        foreignField: "review",
        as: "likes",
      },
    },
    {
      $addFields: {
        likesCount: { $size: "$likes" },
      },
    },
    {
      $sort: {
        likesCount: -1,
        createdAt: -1,
        _id: -1,
      },
    },
    { $limit: 3 },
    {
      $lookup: {
        from: "users",
        localField: "author",
        foreignField: "_id",
        as: "author",
      },
    },
    {
      $unwind: {
        path: "$author",
        preserveNullAndEmptyArrays: true,
      },
    },
    {
      $project: {
        _id: 1,
        text: 1,
        rating: 1,
        createdAt: 1,
        likesCount: 1,
        "author.username": 1,
      },
    },
  ]);
}

async function getConcertDetail(req, res, next) {
  try {
    const referenceMatch = /^(\d+)(?:-(.+))?$/.exec(req.params.concertId);
    const concertId = parseConcertId(referenceMatch?.[1] || "");
    const requestedSlug = referenceMatch?.[2];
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

    const [watchedCount, likedCount, reviewCount, reviews] = await Promise.all([
      Log.countDocuments({ concert: concert._id, watchedAt: { $ne: null } }),
      Log.countDocuments({
        concert: concert._id,
        likedAt: { $exists: true, $ne: null },
      }),
      Review.countDocuments({ concert: concert._id }),
      getReviewPreview(concert._id),
    ]);

    res.json({
      concert: toPublicConcert(concert, req),
      stats: { watchedCount, likedCount, reviewCount },
      reviews: reviews.map(toPublicReview),
      reviewsPath: `/${concert.concertId}-${concert.slug}/reviews`,
      canonicalPath: `/${concert.concertId}-${concert.slug}`,
      isCanonical:
        requestedSlug === undefined || requestedSlug === concert.slug,
    });
  } catch (error) {
    next(error);
  }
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

    const totalFilter = { ...filter };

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

    const [total, concerts] = await Promise.all([
      Concert.countDocuments(totalFilter),
      Concert.find(filter)
        .select(publicConcertFields())
        .sort({ publishedAt: -1, _id: -1 })
        .limit(limit + 1)
        .lean(),
    ]);

    const hasMore = concerts.length > limit;
    const items = hasMore ? concerts.slice(0, limit) : concerts;

    res.json({
      items: items.map((concert) => toPublicConcert(concert, req)),
      nextPageToken: hasMore ? encodePageToken(items[items.length - 1]) : null,
      hasMore,
      total,
    });
  } catch (error) {
    next(error);
  }
});

router.get("/:concertId/thumbnail", async (req, res, next) => {
  try {
    const concertId = parseConcertId(req.params.concertId);
    if (concertId === null) {
      res
        .status(400)
        .json({ message: "concertId must be a positive integer." });
      return;
    }

    const concert = await Concert.findOne({ concertId })
      .select("thumbnailUrl")
      .lean();

    if (!concert?.thumbnailUrl) {
      res.status(404).json({ message: "Concert thumbnail not found." });
      return;
    }

    const sourceUrl = new URL(concert.thumbnailUrl);
    if (
      sourceUrl.protocol !== "https:" ||
      sourceUrl.hostname !== "i.ytimg.com"
    ) {
      res.status(502).json({ message: "Concert thumbnail source is invalid." });
      return;
    }

    const upstreamResponse = await fetch(sourceUrl, {
      signal: AbortSignal.timeout(10000),
    });
    if (!upstreamResponse.ok) {
      res
        .status(502)
        .json({ message: "Concert thumbnail could not be fetched." });
      return;
    }

    const contentType = upstreamResponse.headers.get("content-type") || "";
    if (!contentType.startsWith("image/")) {
      res
        .status(502)
        .json({ message: "Concert thumbnail source is not an image." });
      return;
    }

    const imageBuffer = Buffer.from(await upstreamResponse.arrayBuffer());
    res.set({
      "Cache-Control": "public, max-age=86400, stale-while-revalidate=604800",
      "Content-Type": contentType,
      "Content-Length": imageBuffer.length.toString(),
    });
    res.send(imageBuffer);
  } catch (error) {
    next(error);
  }
});

router.get("/:concertId", getConcertDetail);

module.exports = router;
