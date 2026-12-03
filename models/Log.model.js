const { Schema, model } = require("mongoose");

const logSchema = new Schema(
  {
    user: {
      type: Schema.Types.ObjectId,
      ref: "User",
      required: [true, "Log user is required."],
    },
    concert: {
      type: Schema.Types.ObjectId,
      ref: "Concert",
      required: [true, "Log concert is required."],
    },
    watchedAt: {
      type: Date,
      required: [true, "Log watched date is required."],
    },
    likedAt: {
      type: Date,
      default: null,
    },
  },
  {
    collection: "logs",
    timestamps: true,
  },
);

logSchema.index({ user: 1, concert: 1 }, { unique: true });
logSchema.index({ user: 1, createdAt: -1 });
logSchema.index({ concert: 1, createdAt: -1 });

const Log = model("Log", logSchema);

module.exports = Log;
