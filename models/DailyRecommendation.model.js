const { Schema, model } = require("mongoose");

const dailyRecommendationSchema = new Schema(
  {
    dateKey: {
      type: String,
      required: [true, "Recommendation date key is required."],
      trim: true,
      match: [/^\d{4}-\d{2}-\d{2}$/, "Date key must use YYYY-MM-DD format."],
    },
    timezone: {
      type: String,
      required: [true, "Recommendation timezone is required."],
      trim: true,
    },
    concert: {
      type: Schema.Types.ObjectId,
      ref: "Concert",
      required: [true, "Recommendation concert is required."],
    },
  },
  {
    collection: "dailyRecommendations",
    timestamps: { createdAt: true, updatedAt: false },
  },
);

dailyRecommendationSchema.index({ dateKey: 1 }, { unique: true });

const DailyRecommendation = model(
  "DailyRecommendation",
  dailyRecommendationSchema,
);

module.exports = DailyRecommendation;
