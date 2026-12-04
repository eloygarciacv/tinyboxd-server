const { Schema, model } = require("mongoose");

const reviewSchema = new Schema(
  {
    author: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Review author is required."],
    },
    concert: {
      type: Schema.Types.ObjectId,
      ref: "Concert",
      required: [true, "Review concert is required."],
    },
    text: {
      type: String,
      trim: true,
    },
    rating: {
      type: Number,
      min: [1, "Review rating must be at least 1."],
      max: [5, "Review rating must be at most 5."],
      validate: {
        validator: Number.isInteger,
        message: "Review rating must be an integer.",
      },
    },
  },
  {
    collection: "reviews",
    timestamps: true,
  },
);

reviewSchema.pre("validate", function requireReviewContent() {
  if (typeof this.text === "string") {
    this.text = this.text.trim() || undefined;
  }

  if (!this.text && this.rating == null) {
    this.invalidate("text", "Review must include text or a rating.");
  }
});

reviewSchema.index({ author: 1, concert: 1 }, { unique: true });
reviewSchema.index({ concert: 1, createdAt: -1, _id: -1 });
reviewSchema.index({ author: 1, createdAt: -1 });

const Review = model("Review", reviewSchema);

module.exports = Review;
