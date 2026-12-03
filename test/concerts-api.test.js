const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const concertsRouter = require("../routes/concerts.routes");

const concerts = [
  {
    _id: new Types.ObjectId("000000000000000000000003"),
    concertId: 3,
    artist: "Zed",
    slug: "zed",
    description: "Latest concert",
    publishedAt: new Date("2024-03-01T00:00:00.000Z"),
    thumbnailUrl: "https://example.com/zed.jpg",
    youtube: {
      videoId: "zed-video",
      viewCount: 30,
      likeCount: 3,
      lastSyncedAt: new Date("2024-03-02T00:00:00.000Z"),
    },
  },
  {
    _id: new Types.ObjectId("000000000000000000000002"),
    concertId: 2,
    artist: "Beyonce",
    slug: "beyonce",
    description: "Middle concert",
    publishedAt: new Date("2024-02-01T00:00:00.000Z"),
    thumbnailUrl: "https://example.com/beyonce.jpg",
    youtube: { videoId: "beyonce-video", viewCount: 20, likeCount: 2 },
  },
  {
    _id: new Types.ObjectId("000000000000000000000001"),
    concertId: 1,
    artist: "Adele",
    slug: "adele",
    description: "Oldest concert",
    publishedAt: new Date("2024-01-01T00:00:00.000Z"),
    thumbnailUrl: "https://example.com/adele.jpg",
    youtube: { videoId: "adele-video", viewCount: 10, likeCount: 1 },
  },
  {
    _id: new Types.ObjectId("000000000000000000000004"),
    concertId: 4,
    artist: "Beyonce",
    slug: "beyonce",
    description: "Another Beyonce concert",
    publishedAt: new Date("2024-02-01T00:00:00.000Z"),
    thumbnailUrl: "https://example.com/beyonce-2.jpg",
    youtube: { videoId: "beyonce-video-2", viewCount: 25, likeCount: 4 },
  },
];

function createQuery(value) {
  return {
    value: [...value],
    select() {
      return this;
    },
    sort(sort) {
      assert.deepEqual(sort, { publishedAt: -1, _id: -1 });
      this.value.sort((left, right) => {
        const publishedDifference = right.publishedAt - left.publishedAt;
        if (publishedDifference !== 0) {
          return publishedDifference;
        }

        return right._id.toString().localeCompare(left._id.toString());
      });
      return this;
    },
    limit(limit) {
      this.value = this.value.slice(0, limit);
      return this;
    },
    lean: async function lean() {
      return this.value;
    },
  };
}

function filterConcerts(filter) {
  return concerts.filter((concert) => {
    if (
      filter.artist &&
      !new RegExp(filter.artist.$regex, filter.artist.$options).test(
        concert.artist,
      )
    ) {
      return false;
    }

    if (!filter.$or) {
      return true;
    }

    return filter.$or.some((condition) => {
      if (condition.publishedAt?.$lt) {
        return concert.publishedAt < condition.publishedAt.$lt;
      }

      return (
        concert.publishedAt.getTime() === condition.publishedAt.getTime() &&
        concert._id.toString() < condition._id.$lt.toString()
      );
    });
  });
}

function request(server, path) {
  return new Promise((resolve, reject) => {
    const request = http.get(`${server.url}${path}`, (response) => {
      let body = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        body += chunk;
      });
      response.on("end", () => {
        resolve({ status: response.statusCode, body: JSON.parse(body) });
      });
    });
    request.on("error", reject);
  });
}

test("concert API supports pagination, search, limits, detail and validation", async (t) => {
  const originalFind = Concert.find;
  const originalFindOne = Concert.findOne;
  const originalLogCount = Log.countDocuments;
  const originalReviewCount = Review.countDocuments;
  const app = express();
  const server = http.createServer(app);

  Concert.find = (filter) => createQuery(filterConcerts(filter));
  Concert.findOne = ({ concertId }) => ({
    select() {
      return this;
    },
    lean: async () =>
      concerts.find((concert) => concert.concertId === concertId),
  });
  Log.countDocuments = async (filter) => (filter.likedAt ? 2 : 4);
  Review.countDocuments = async () => 1;

  t.after(() => {
    Concert.find = originalFind;
    Concert.findOne = originalFindOne;
    Log.countDocuments = originalLogCount;
    Review.countDocuments = originalReviewCount;
    server.close();
  });

  app.use("/api/concerts", concertsRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const firstPage = await request(server, "/api/concerts?limit=2");
  assert.equal(firstPage.status, 200);
  assert.deepEqual(
    firstPage.body.items.map((item) => item.concertId),
    [3, 4],
  );
  assert.equal(firstPage.body.hasMore, true);
  assert.ok(firstPage.body.nextPageToken);
  assert.equal(firstPage.body.nextPageToken.length, 24);
  assert.equal(firstPage.body.items[0]._id, undefined);
  assert.equal(firstPage.body.items[0].youtube.lastSyncedAt, undefined);

  const secondPage = await request(
    server,
    `/api/concerts?limit=2&page=${encodeURIComponent(firstPage.body.nextPageToken)}`,
  );
  assert.equal(secondPage.status, 200);
  assert.deepEqual(
    secondPage.body.items.map((item) => item.concertId),
    [2, 1],
  );
  assert.equal(secondPage.body.hasMore, false);
  assert.equal(secondPage.body.nextPageToken, null);

  const search = await request(server, "/api/concerts?search=bey");
  assert.equal(search.status, 200);
  assert.deepEqual(
    search.body.items.map((item) => item.concertId),
    [4, 2],
  );

  const cappedLimit = await request(server, "/api/concerts?limit=999");
  assert.equal(cappedLimit.status, 200);
  assert.equal(cappedLimit.body.items.length, 4);

  const detail = await request(server, "/api/concerts/2");
  assert.equal(detail.status, 200);
  assert.equal(detail.body.concert.artist, "Beyonce");
  assert.equal(detail.body.concert._id, undefined);
  assert.deepEqual(detail.body.stats, {
    watchedCount: 4,
    likedCount: 2,
    reviewCount: 1,
  });

  const invalidId = await request(server, "/api/concerts/not-a-number");
  assert.equal(invalidId.status, 400);

  const invalidLimit = await request(server, "/api/concerts?limit=0");
  assert.equal(invalidLimit.status, 400);

  const invalidPage = await request(server, "/api/concerts?page=invalid");
  assert.equal(invalidPage.status, 400);
});
