const { Schema, model } = require("mongoose");

const reviewLikeSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Review like user is required."],
    },
    review: {
      type: Schema.Types.ObjectId,
      ref: "Review",
      required: [true, "Review like review is required."],
    },
  },
  {
    collection: "reviewLikes",
    timestamps: { createdAt: true, updatedAt: false },
  },
);

reviewLikeSchema.index({ user: 1, review: 1 }, { unique: true });

const ReviewLike = model("ReviewLike", reviewLikeSchema);

module.exports = ReviewLike;
