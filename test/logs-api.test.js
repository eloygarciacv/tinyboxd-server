const assert = require("node:assert/strict");
const http = require("node:http");
const jwt = require("jsonwebtoken");
const test = require("node:test");
const express = require("express");
const { Types } = require("mongoose");

const Concert = require("../models/Concert.model");
const Activity = require("../models/Activity.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const logsRouter = require("../routes/logs.routes");

process.env.TOKEN_SECRET = process.env.TOKEN_SECRET || "logs-api-test-secret";

const userId = new Types.ObjectId("000000000000000000000101");
const concerts = Array.from({ length: 5 }, (_, index) => ({
  _id: new Types.ObjectId(`00000000000000000000020${index + 1}`),
  concertId: index + 1,
}));

function createDocument(data) {
  const now = new Date();
  return {
    _id: new Types.ObjectId(),
    ...data,
    createdAt: now,
    updatedAt: now,
    async save() {
      this.updatedAt = new Date();
      return this;
    },
  };
}

function query(value) {
  return {
    select() {
      return this;
    },
    lean: async () => value,
  };
}

function request(server, { method = "GET", path, token, body } = {}) {
  return new Promise((resolve, reject) => {
    const requestBody = body === undefined ? "" : JSON.stringify(body);
    const request = http.request(
      `${server.url}${path}`,
      {
        method,
        headers: {
          ...(token ? { authorization: `Bearer ${token}` } : {}),
          ...(body === undefined
            ? {}
            : {
                "content-type": "application/json",
                "content-length": Buffer.byteLength(requestBody),
              }),
        },
      },
      (response) => {
        let responseBody = "";
        response.setEncoding("utf8");
        response.on("data", (chunk) => {
          responseBody += chunk;
        });
        response.on("end", () => {
          resolve({
            status: response.statusCode,
            body: responseBody ? JSON.parse(responseBody) : null,
          });
        });
      },
    );

    request.on("error", reject);
    if (requestBody) {
      request.write(requestBody);
    }
    request.end();
  });
}

test("logs API supports the five New Log scenarios and protected edits", async (t) => {
  const originalConcertFindOne = Concert.findOne;
  const originalActivityUpdateOne = Activity.updateOne;
  const originalActivityDeleteOne = Activity.deleteOne;
  const originalActivityDeleteMany = Activity.deleteMany;
  const originalLogFindOne = Log.findOne;
  const originalLogCreate = Log.create;
  const originalLogDeleteOne = Log.deleteOne;
  const originalReviewFindOne = Review.findOne;
  const originalReviewCreate = Review.create;
  const originalReviewDeleteOne = Review.deleteOne;
  const logs = [];
  const reviews = [];
  const activities = [];

  Activity.updateOne = async (filter, update) => {
    const exists = activities.some(
      (activity) =>
        activity.actor.toString() === filter.actor.toString() &&
        activity.type === filter.type &&
        activity.concert.toString() === filter.concert.toString() &&
        (activity.review?.toString() || null) ===
          (filter.review?.toString() || null),
    );

    if (!exists) {
      activities.push(createDocument(update.$setOnInsert));
    }
  };
  Activity.deleteOne = async (filter) => {
    const index = activities.findIndex(
      (activity) =>
        activity.actor.toString() === filter.actor.toString() &&
        activity.type === filter.type &&
        activity.concert.toString() === filter.concert.toString() &&
        (activity.review?.toString() || null) ===
          (filter.review?.toString() || null),
    );
    if (index === -1) return { deletedCount: 0 };
    activities.splice(index, 1);
    return { deletedCount: 1 };
  };
  Activity.deleteMany = async (filter) => {
    const matching = activities.filter(
      (activity) =>
        activity.actor.toString() === filter.actor.toString() &&
        activity.type === filter.type &&
        activity.concert.toString() === filter.concert.toString(),
    );
    matching.forEach((activity) => {
      activities.splice(activities.indexOf(activity), 1);
    });
    return { deletedCount: matching.length };
  };

  Concert.findOne = ({ concertId }) =>
    query(concerts.find((concert) => concert.concertId === concertId));
  Log.findOne = async ({ user, concert }) =>
    logs.find(
      (log) =>
        log.user.toString() === user.toString() &&
        log.concert.toString() === concert.toString(),
    ) || null;
  Log.create = async (data) => {
    const log = createDocument(data);
    logs.push(log);
    return log;
  };
  Log.deleteOne = async ({ user, concert }) => {
    const index = logs.findIndex(
      (log) =>
        log.user.toString() === user.toString() &&
        log.concert.toString() === concert.toString(),
    );
    if (index === -1) {
      return { deletedCount: 0 };
    }
    logs.splice(index, 1);
    return { deletedCount: 1 };
  };
  Review.findOne = async ({ author, concert }) =>
    reviews.find(
      (review) =>
        review.author.toString() === author.toString() &&
        review.concert.toString() === concert.toString(),
    ) || null;
  Review.create = async (data) => {
    const review = createDocument(data);
    reviews.push(review);
    return review;
  };
  Review.deleteOne = async ({ _id, author, concert }) => {
    const index = reviews.findIndex((review) => {
      if (_id) {
        return review._id.toString() === _id.toString();
      }
      return (
        review.author.toString() === author.toString() &&
        review.concert.toString() === concert.toString()
      );
    });
    if (index === -1) {
      return { deletedCount: 0 };
    }
    reviews.splice(index, 1);
    return { deletedCount: 1 };
  };

  const app = express();
  app.use(express.json());
  app.use("/api/logs", logsRouter);
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const token = jwt.sign(
    { _id: userId.toString(), email: "listener@example.com", role: "user" },
    process.env.TOKEN_SECRET,
  );

  t.after(() => {
    Concert.findOne = originalConcertFindOne;
    Activity.updateOne = originalActivityUpdateOne;
    Activity.deleteOne = originalActivityDeleteOne;
    Activity.deleteMany = originalActivityDeleteMany;
    Log.findOne = originalLogFindOne;
    Log.create = originalLogCreate;
    Log.deleteOne = originalLogDeleteOne;
    Review.findOne = originalReviewFindOne;
    Review.create = originalReviewCreate;
    Review.deleteOne = originalReviewDeleteOne;
    server.close();
  });

  const emptyLog = await request(server, {
    method: "GET",
    path: "/api/logs/1",
    token,
  });
  assert.deepEqual(emptyLog, {
    status: 200,
    body: { concertId: 1, log: null, review: null },
  });

  const watchedOnly = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 1 },
  });
  assert.equal(watchedOnly.status, 201);
  assert.equal(watchedOnly.body.review, null);
  assert.ok(watchedOnly.body.log.watchedAt);
  assert.equal(watchedOnly.body.log.likedAt, null);

  const watchedAndLiked = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 2, liked: true },
  });
  assert.equal(watchedAndLiked.status, 201);
  assert.ok(watchedAndLiked.body.log.likedAt);

  const textOnly = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 3, text: "A beautiful performance." },
  });
  assert.equal(textOnly.status, 201);
  assert.equal(textOnly.body.review.text, "A beautiful performance.");
  assert.equal(textOnly.body.review.rating, null);

  const ratingOnly = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 4, rating: 4 },
  });
  assert.equal(ratingOnly.status, 201);
  assert.equal(ratingOnly.body.review.text, null);
  assert.equal(ratingOnly.body.review.rating, 4);

  const textAndRating = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: {
      concertId: 5,
      liked: true,
      text: "The full set is fantastic.",
      rating: 5,
    },
  });
  assert.equal(textAndRating.status, 201);
  assert.equal(textAndRating.body.review.rating, 5);
  assert.ok(textAndRating.body.log.likedAt);

  const existingLog = await request(server, {
    method: "GET",
    path: "/api/logs/5",
    token,
  });
  assert.equal(existingLog.status, 200);
  assert.equal(existingLog.body.concertId, 5);
  assert.ok(existingLog.body.log.watchedAt);
  assert.ok(existingLog.body.log.likedAt);
  assert.deepEqual(existingLog.body.review, {
    id: existingLog.body.review.id,
    concertId: 5,
    text: "The full set is fantastic.",
    rating: 5,
    createdAt: existingLog.body.review.createdAt,
    updatedAt: existingLog.body.review.updatedAt,
  });

  const repeated = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: {
      concertId: 5,
      liked: true,
      text: "The full set is fantastic.",
      rating: 5,
    },
  });
  assert.equal(repeated.status, 200);
  assert.equal(logs.length, 5);
  assert.equal(reviews.length, 3);
  assert.deepEqual(activities.map((activity) => activity.type).sort(), [
    "likedConcert",
    "likedConcert",
    "reviewedConcert",
    "reviewedConcert",
    "reviewedConcert",
    "watchedConcert",
    "watchedConcert",
    "watchedConcert",
    "watchedConcert",
    "watchedConcert",
  ]);

  const removedReview = await request(server, {
    method: "PATCH",
    path: "/api/logs/5",
    token,
    body: { removeReview: true, liked: false },
  });
  assert.equal(removedReview.status, 200);
  assert.equal(removedReview.body.review, null);
  assert.equal(removedReview.body.log.likedAt, null);
  assert.equal(logs.length, 5);
  assert.equal(reviews.length, 2);
  assert.equal(
    activities.filter((activity) => activity.concert.equals(concerts[4]._id))
      .length,
    1,
  );

  const deleted = await request(server, {
    method: "DELETE",
    path: "/api/logs/5",
    token,
  });
  assert.deepEqual(deleted, {
    status: 200,
    body: { concertId: 5, deleted: true },
  });
  assert.equal(logs.length, 4);

  const invalidReview = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 1, text: "   " },
  });
  assert.equal(invalidReview.status, 400);
  assert.match(invalidReview.body.message, /text or a rating/);

  const invalidIdentity = await request(server, {
    method: "POST",
    path: "/api/logs",
    token,
    body: { concertId: 1, user: new Types.ObjectId().toString() },
  });
  assert.equal(invalidIdentity.status, 400);

  const missingToken = await request(server, {
    method: "POST",
    path: "/api/logs",
    body: { concertId: 1 },
  });
  assert.equal(missingToken.status, 401);
});
