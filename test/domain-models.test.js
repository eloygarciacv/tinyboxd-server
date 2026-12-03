const assert = require("node:assert/strict");
const test = require("node:test");
const { Types } = require("mongoose");

const Activity = require("../models/Activity.model");
const DailyRecommendation = require("../models/DailyRecommendation.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const ReviewLike = require("../models/ReviewLike.model");

const user = new Types.ObjectId();
const concert = new Types.ObjectId();
const review = new Types.ObjectId();

test("accepts valid domain documents", async () => {
  const documents = [
    new Log({ user, concert, watchedAt: new Date() }),
    new Review({ author: user, concert, text: "A great performance." }),
    new Review({ author: user, concert, rating: 5 }),
    new ReviewLike({ user, review }),
    new Activity({ actor: user, type: "watchedConcert", concert }),
    new Activity({ actor: user, type: "likedReview", review }),
    new DailyRecommendation({
      dateKey: "2026-12-03",
      timezone: "Europe/Madrid",
      concert,
    }),
  ];

  for (const document of documents) {
    await assert.doesNotReject(document.validate());
  }
});

test("rejects an empty review", async () => {
  const invalidReview = new Review({ author: user, concert, text: "   " });

  await assert.rejects(
    invalidReview.validate(),
    /Review must include text or a rating/,
  );
});

test("rejects ratings outside 1 to 5 and non-integer ratings", async () => {
  const invalidRatings = [0, 6, 3.5];

  for (const rating of invalidRatings) {
    const invalidReview = new Review({ author: user, concert, rating });

    await assert.rejects(invalidReview.validate());
  }
});

test("rejects invalid activity types and recommendation date keys", async () => {
  const invalidActivity = new Activity({
    actor: user,
    type: "createdList",
    concert,
  });
  const invalidRecommendation = new DailyRecommendation({
    dateKey: "03-12-2026",
    timezone: "Europe/Madrid",
    concert,
  });

  await assert.rejects(invalidActivity.validate());
  await assert.rejects(invalidRecommendation.validate());
});
