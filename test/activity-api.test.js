const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const { Types } = require("mongoose");

const Activity = require("../models/Activity.model");
const activityRouter = require("../routes/activity.routes");

const actorId = new Types.ObjectId("000000000000000000000101");
const concertId = new Types.ObjectId("000000000000000000000201");
const reviewId = new Types.ObjectId("000000000000000000000301");
const activities = [
  {
    _id: new Types.ObjectId("000000000000000000000003"),
    type: "reviewedConcert",
    actor: { username: "newest", avatar: null },
    concert: {
      concertId: 7,
      artist: "Tiny Desk Artist",
      slug: "tiny-desk-artist",
    },
    review: {
      _id: reviewId,
      text: "A beautiful performance.",
      rating: 5,
      createdAt: new Date("2024-03-03T00:00:00.000Z"),
    },
    createdAt: new Date("2024-03-03T00:00:00.000Z"),
  },
  {
    _id: new Types.ObjectId("000000000000000000000002"),
    type: "likedConcert",
    actor: { username: "same-day", avatar: "avatar.jpg" },
    concert: {
      concertId: 7,
      artist: "Tiny Desk Artist",
      slug: "tiny-desk-artist",
    },
    review: null,
    createdAt: new Date("2024-03-03T00:00:00.000Z"),
  },
  {
    _id: new Types.ObjectId("000000000000000000000001"),
    type: "watchedConcert",
    actor: null,
    concert: null,
    review: null,
    createdAt: new Date("2024-03-02T00:00:00.000Z"),
  },
];

function matchesCursor(activity, filter) {
  if (!filter.$or) return true;

  return filter.$or.some((condition) => {
    if (condition.createdAt?.$lt) {
      return activity.createdAt < condition.createdAt.$lt;
    }

    return (
      activity.createdAt.getTime() === condition.createdAt.getTime() &&
      activity._id.toString() < condition._id.$lt.toString()
    );
  });
}

function createActivityQuery(filter) {
  return {
    value: activities.filter((activity) => matchesCursor(activity, filter)),
    select(fields) {
      assert.equal(fields, "actor type concert review createdAt");
      return this;
    },
    populate(path, fields) {
      assert.ok(["actor", "concert", "review"].includes(path));
      assert.equal(typeof fields, "string");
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

test("activity API paginates all event types and preserves missing references", async (t) => {
  const originalFind = Activity.find;
  const app = express();
  const server = http.createServer(app);

  Activity.find = (filter) => createActivityQuery(filter);

  t.after(() => {
    Activity.find = originalFind;
    server.close();
  });

  app.use("/api/activity", activityRouter);
  await new Promise((resolve) => server.listen(0, resolve));
  server.url = `http://127.0.0.1:${server.address().port}`;

  const firstPage = await request(server, "/api/activity?limit=2");
  assert.equal(firstPage.status, 200);
  assert.deepEqual(
    firstPage.body.items.map((item) => item.type),
    ["reviewedConcert", "likedConcert"],
  );
  assert.equal(firstPage.body.items[0].actor.username, "newest");
  assert.equal(firstPage.body.items[0].review.rating, 5);
  assert.equal(firstPage.body.items[1].actor.avatar, "avatar.jpg");
  assert.equal(firstPage.body.hasMore, true);
  assert.equal(firstPage.body.nextCursor.length, 24);

  const secondPage = await request(
    server,
    `/api/activity?limit=2&cursor=${encodeURIComponent(firstPage.body.nextCursor)}`,
  );
  assert.equal(secondPage.status, 200);
  assert.deepEqual(
    secondPage.body.items.map((item) => item.type),
    ["watchedConcert"],
  );
  assert.equal(secondPage.body.items[0].actor, null);
  assert.equal(secondPage.body.items[0].concert, null);
  assert.equal(secondPage.body.hasMore, false);
  assert.equal(secondPage.body.nextCursor, null);

  const invalidCursor = await request(server, "/api/activity?cursor=invalid");
  assert.equal(invalidCursor.status, 400);
});
