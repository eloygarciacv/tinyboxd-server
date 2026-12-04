const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const Review = require("../models/Review.model");
const concertsRouter = require("../routes/concerts.routes");

const concertId = new Types.ObjectId("000000000000000000000010");
const reviews = [
  {
    _id: new Types.ObjectId("000000000000000000000003"),
    concert: concertId,
    author: { username: "newest" },
    text: undefined,
    rating: 5,
    createdAt: new Date("2024-03-03T00:00:00.000Z"),
  },
  {
    _id: new Types.ObjectId("000000000000000000000002"),
    concert: concertId,
    author: { username: "same-day" },
    text: "A beautiful performance.",
    rating: null,
    createdAt: new Date("2024-03-03T00:00:00.000Z"),
  },
  {
    _id: new Types.ObjectId("000000000000000000000001"),
    concert: concertId,
    author: { username: "older" },
    text: "Still thinking about this one.",
    rating: 4,
    createdAt: new Date("2024-03-02T00:00:00.000Z"),
  },
];

function matchesCursor(review, filter) {
  if (!filter.$or) return true;

  return filter.$or.some((condition) => {
    if (condition.createdAt?.$lt) {
      return review.createdAt < condition.createdAt.$lt;
    }

    return (
      review.createdAt.getTime() === condition.createdAt.getTime() &&
      review._id.toString() < condition._id.$lt.toString()
    );
  });
}

function createReviewQuery(filter) {
  return {
    value: reviews
      .filter((review) => review.concert.equals(filter.concert))
      .filter((review) => matchesCursor(review, filter)),
    select(fields) {
      assert.equal(fields, "author text rating createdAt");
      return this;
    },
    populate(path, fields) {
      assert.equal(path, "author");
      assert.equal(fields, "username");
      return this;
    },
    sort(sort) {
      assert.deepEqual(sort, { createdAt: -1, _id: -1 });
      this.value.sort((left, right) => {
        const createdDifference = right.createdAt - left.createdAt;
        if (createdDifference !== 0) return createdDifference;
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

test("review API paginates newest first with a stable cursor", async (t) => {
  const originalFindOne = Concert.findOne;
  const originalFind = Review.find;
  const app = express();
  const server = http.createServer(app);

  Concert.findOne = ({ concertId: requestedConcertId }) => ({
    select(fields) {
      assert.equal(fields, "_id concertId artist slug");
      return this;
    },
    lean: async () =>
      requestedConcertId === 10
        ? {
            _id: concertId,
            concertId: 10,
            artist: "Tiny Desk Artist",
            slug: "tiny-desk-artist",
          }
        : null,
  });
  Review.find = (filter) => {
    assert.equal(filter.concert, concertId);
    return createReviewQuery(filter);
  };

  t.after(() => {
    Concert.findOne = originalFindOne;
    Review.find = originalFind;
    server.close();
  });

  app.use("/api/concerts", concertsRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const firstPage = await request(
    server,
    "/api/concerts/10-tiny-desk-artist/reviews?limit=2",
  );
  assert.equal(firstPage.status, 200);
  assert.deepEqual(
    firstPage.body.items.map((review) => review.reviewId),
    ["000000000000000000000003", "000000000000000000000002"],
  );
  assert.equal(firstPage.body.items[0].text, null);
  assert.equal(firstPage.body.items[0].rating, 5);
  assert.equal(firstPage.body.items[1].text, "A beautiful performance.");
  assert.equal(firstPage.body.items[1].rating, null);
  assert.equal(firstPage.body.hasMore, true);
  assert.equal(firstPage.body.nextCursor.length, 24);

  const secondPage = await request(
    server,
    `/api/concerts/10-tiny-desk-artist/reviews?limit=2&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`,
  );
  assert.equal(secondPage.status, 200);
  assert.deepEqual(
    secondPage.body.items.map((review) => review.reviewId),
    ["000000000000000000000001"],
  );
  assert.equal(secondPage.body.hasMore, false);
  assert.equal(secondPage.body.nextCursor, null);

  const unsupportedSort = await request(
    server,
    "/api/concerts/10/reviews?sort=likes",
  );
  assert.equal(unsupportedSort.status, 400);

  const invalidCursor = await request(
    server,
    "/api/concerts/10/reviews?cursor=invalid",
  );
  assert.equal(invalidCursor.status, 400);
});
