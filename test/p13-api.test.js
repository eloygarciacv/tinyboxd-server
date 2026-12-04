const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const DailyRecommendation = require("../models/DailyRecommendation.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const concertsRouter = require("../routes/concerts.routes");
const recommendationsRouter = require("../routes/recommendations.routes");
const { getDateKey } = require("../utils/date-key");

const eligibleConcert = {
  _id: new Types.ObjectId("000000000000000000000001"),
  concertId: 1,
  artist: "Eligible Artist",
  slug: "eligible-artist",
  description: "A quiet performance.",
  publishedAt: new Date("2024-01-01T00:00:00.000Z"),
  thumbnailUrl: "https://i.ytimg.com/vi/eligible/hqdefault.jpg",
  youtube: { videoId: "eligible", viewCount: 999999, likeCount: 10 },
};

const ineligibleConcert = {
  ...eligibleConcert,
  _id: new Types.ObjectId("000000000000000000000002"),
  concertId: 2,
  artist: "Ineligible Artist",
  slug: "ineligible-artist",
  youtube: { videoId: "ineligible", viewCount: 1000000, likeCount: 10 },
};

function request(server, path) {
  return new Promise((resolve, reject) => {
    http
      .get(`${server.url}${path}`, (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          body += chunk;
        });
        response.on("end", () => {
          resolve({ status: response.statusCode, body: JSON.parse(body) });
        });
      })
      .on("error", reject);
  });
}

function query(value) {
  return { lean: async () => value };
}

test("recommendation date keys use Europe/Madrid midnight", () => {
  assert.equal(getDateKey(new Date("2026-12-03T23:30:00.000Z")), "2026-12-04");
  assert.equal(getDateKey(new Date("2026-12-04T22:59:00.000Z")), "2026-12-04");
});

test("today recommendation is eligible and stable across same-day calls", async (t) => {
  const originalFind = Concert.find;
  const originalFindOne = Concert.findOne;
  const originalRecommendationFindOne = DailyRecommendation.findOne;
  const originalRecommendationCreate = DailyRecommendation.create;
  const originalLogCountDocuments = Log.countDocuments;
  const originalReviewCountDocuments = Review.countDocuments;
  const app = express();
  const server = http.createServer(app);
  let storedRecommendation = null;
  let createCalls = 0;

  Concert.find = (filter) => {
    assert.deepEqual(filter, { "youtube.viewCount": { $lt: 1000000 } });
    return query([eligibleConcert]);
  };
  Concert.findOne = ({ _id }) =>
    query(
      _id.toString() === eligibleConcert._id.toString()
        ? eligibleConcert
        : null,
    );
  DailyRecommendation.findOne = () => query(storedRecommendation);
  DailyRecommendation.create = async (value) => {
    createCalls += 1;
    storedRecommendation = { ...value };
    return storedRecommendation;
  };
  Log.countDocuments = async ({ likedAt }) => (likedAt ? 4 : 7);
  Review.countDocuments = async () => 2;

  t.after(() => {
    Concert.find = originalFind;
    Concert.findOne = originalFindOne;
    DailyRecommendation.findOne = originalRecommendationFindOne;
    DailyRecommendation.create = originalRecommendationCreate;
    Log.countDocuments = originalLogCountDocuments;
    Review.countDocuments = originalReviewCountDocuments;
    server.close();
  });

  app.use("/api/recommendations", recommendationsRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const firstCall = await request(server, "/api/recommendations/today");
  const secondCall = await request(server, "/api/recommendations/today");

  assert.equal(firstCall.status, 200);
  assert.equal(secondCall.status, 200);
  assert.equal(firstCall.body.dateKey, secondCall.body.dateKey);
  assert.equal(firstCall.body.concert.concertId, 1);
  assert.equal(secondCall.body.concert.concertId, 1);
  assert.deepEqual(firstCall.body.stats, {
    watchedCount: 7,
    likedCount: 4,
    reviewCount: 2,
  });
  assert.equal(createCalls, 1);
  assert.notEqual(firstCall.body.dateKey, undefined);
  assert.notEqual(ineligibleConcert.youtube.viewCount, 999999);
});

test("concurrent recommendation creation resolves the duplicate-key race", async (t) => {
  const originalFind = Concert.find;
  const originalFindOne = Concert.findOne;
  const originalRecommendationFindOne = DailyRecommendation.findOne;
  const originalRecommendationCreate = DailyRecommendation.create;
  const originalLogCountDocuments = Log.countDocuments;
  const originalReviewCountDocuments = Review.countDocuments;
  const app = express();
  const server = http.createServer(app);
  let storedRecommendation = null;
  let recommendationReads = 0;
  let createCalls = 0;

  Concert.find = () => query([eligibleConcert]);
  Concert.findOne = () => query(eligibleConcert);
  DailyRecommendation.findOne = () => {
    recommendationReads += 1;
    return query(recommendationReads <= 2 ? null : storedRecommendation);
  };
  DailyRecommendation.create = async (value) => {
    createCalls += 1;
    if (createCalls === 1) {
      storedRecommendation = { ...value };
      return storedRecommendation;
    }

    const error = new Error("duplicate recommendation");
    error.code = 11000;
    throw error;
  };
  Log.countDocuments = async () => 1;
  Review.countDocuments = async () => 1;

  t.after(() => {
    Concert.find = originalFind;
    Concert.findOne = originalFindOne;
    DailyRecommendation.findOne = originalRecommendationFindOne;
    DailyRecommendation.create = originalRecommendationCreate;
    Log.countDocuments = originalLogCountDocuments;
    Review.countDocuments = originalReviewCountDocuments;
    server.close();
  });

  app.use("/api/recommendations", recommendationsRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const responses = await Promise.all([
    request(server, "/api/recommendations/today"),
    request(server, "/api/recommendations/today"),
  ]);

  assert.deepEqual(
    responses.map((response) => response.status),
    [200, 200],
  );
  assert.deepEqual(
    responses.map((response) => response.body.concert.concertId),
    [1, 1],
  );
  assert.equal(createCalls, 2);
});

test("popular concerts expose derived counts and score", async (t) => {
  const originalAggregate = Concert.aggregate;
  const app = express();
  const server = http.createServer(app);

  Concert.aggregate = async (pipeline) => {
    const lookups = pipeline.filter((stage) => stage.$lookup);
    assert.equal(lookups.length, 3);
    assert.equal(
      lookups[0].$lookup.pipeline.some(
        (stage) => stage.$group?._id === "$user",
      ),
      true,
    );
    assert.equal(
      lookups[1].$lookup.pipeline.some(
        (stage) => stage.$group?._id === "$user",
      ),
      true,
    );

    return [
      {
        ...eligibleConcert,
        watchedCount: 2,
        likedCount: 1,
        reviewCount: 2,
        popularityScore: 5,
      },
    ];
  };

  t.after(() => {
    Concert.aggregate = originalAggregate;
    server.close();
  });

  app.use("/api/concerts", concertsRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const response = await request(server, "/api/concerts/popular?limit=3");

  assert.equal(response.status, 200);
  assert.deepEqual(response.body.items[0], {
    concertId: 1,
    artist: "Eligible Artist",
    slug: "eligible-artist",
    description: "A quiet performance.",
    publishedAt: "2024-01-01T00:00:00.000Z",
    thumbnailUrl: `${server.url}/api/concerts/1/thumbnail`,
    youtube: { videoId: "eligible", viewCount: 999999, likeCount: 10 },
    watchedCount: 2,
    likedCount: 1,
    reviewCount: 2,
    popularityScore: 5,
  });
});
