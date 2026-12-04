const { Schema, model } = require("mongoose");

const activitySchema = new Schema(
  {
    actor: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Activity actor is required."],
    },
    type: {
      type: String,
      enum: [
        "watchedConcert",
        "likedConcert",
        "reviewedConcert",
        "likedReview",
      ],
      required: [true, "Activity type is required."],
    },
    concert: {
      type: Schema.Types.ObjectId,
      ref: "Concert",
      default: null,
    },
    review: {
      type: Schema.Types.ObjectId,
      ref: "Review",
      default: null,
    },
  },
  {
    collection: "activities",
    timestamps: { createdAt: true, updatedAt: false },
  },
);

activitySchema.index({ createdAt: -1, _id: -1 });
activitySchema.index({ actor: 1, createdAt: -1 });
activitySchema.index({ concert: 1, createdAt: -1 });
activitySchema.index(
  { actor: 1, type: 1, concert: 1, review: 1 },
  { unique: true },
);

const Activity = model("Activity", activitySchema);

module.exports = Activity;
