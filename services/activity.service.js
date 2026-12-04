const Activity = require("../models/Activity.model");

const EVENT_TYPES = {
  WATCHED: "watchedConcert",
  LIKED: "likedConcert",
  REVIEWED: "reviewedConcert",
};

function getActivityFilter({ actor, type, concert, review = null }) {
  return {
    actor,
    type,
    concert,
    review: review || null,
  };
}

async function ensureActivity({ actor, type, concert, review = null }) {
  try {
    await Activity.updateOne(
      getActivityFilter({ actor, type, concert, review }),
      {
        $setOnInsert: {
          actor,
          type,
          concert,
          review: review || null,
        },
      },
      { upsert: true },
    );
  } catch (error) {
    if (error?.code !== 11000) {
      throw error;
    }
  }
}

function removeActivity({ actor, type, concert, review = null }) {
  return Activity.deleteOne(
    getActivityFilter({ actor, type, concert, review }),
  );
}

function removeReviewedActivity({ actor, concert }) {
  return Activity.deleteMany({
    actor,
    type: EVENT_TYPES.REVIEWED,
    concert,
  });
}

async function syncActivities({ actor, concert, log, review }) {
  const operations = [
    log?.watchedAt
      ? ensureActivity({
          actor,
          type: EVENT_TYPES.WATCHED,
          concert,
        })
      : removeActivity({
          actor,
          type: EVENT_TYPES.WATCHED,
          concert,
        }),
    log?.likedAt
      ? ensureActivity({
          actor,
          type: EVENT_TYPES.LIKED,
          concert,
        })
      : removeActivity({
          actor,
          type: EVENT_TYPES.LIKED,
          concert,
        }),
    review
      ? ensureActivity({
          actor,
          type: EVENT_TYPES.REVIEWED,
          concert,
          review: review._id,
        })
      : removeReviewedActivity({ actor, concert }),
  ];

  await Promise.all(operations);
}

async function removeActivities({ actor, concert }) {
  await Activity.deleteMany({ actor, concert });
}

module.exports = {
  EVENT_TYPES,
  ensureActivity,
  removeActivities,
  syncActivities,
};
