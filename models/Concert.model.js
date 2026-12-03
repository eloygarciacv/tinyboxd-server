const { Schema, model } = require("mongoose");
const slugify = require("../utils/slugify");

const youtubeSchema = new Schema(
  {
    videoId: {
      type: String,
      required: [true, "YouTube video ID is required."],
      trim: true,
    },
    viewCount: {
      type: Number,
      required: [true, "YouTube view count is required."],
      min: [0, "YouTube view count cannot be negative."],
    },
    likeCount: {
      type: Number,
      required: [true, "YouTube like count is required."],
      min: [0, "YouTube like count cannot be negative."],
    },
    lastSyncedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { _id: false },
);

const concertSchema = new Schema(
  {
    concertId: {
      type: Number,
      required: [true, "Concert ID is required."],
      min: [1, "Concert ID must be a positive integer."],
      validate: {
        validator: Number.isInteger,
        message: "Concert ID must be a positive integer.",
      },
    },
    artist: {
      type: String,
      required: [true, "Artist is required."],
      trim: true,
      minlength: [1, "Artist cannot be empty."],
    },
    slug: {
      type: String,
      required: [true, "Concert slug is required."],
      trim: true,
      minlength: [1, "Concert slug cannot be empty."],
    },
    description: {
      type: String,
      default: "",
      trim: true,
    },
    publishedAt: {
      type: Date,
      required: [true, "Published date is required."],
    },
    thumbnailUrl: {
      type: String,
      required: [true, "Thumbnail URL is required."],
      trim: true,
    },
    youtube: {
      type: youtubeSchema,
      required: [true, "YouTube data is required."],
    },
  },
  {
    collection: "concerts",
    timestamps: true,
  },
);

concertSchema.pre("validate", function setConcertSlug() {
  if (this.isModified("artist") || !this.slug) {
    this.slug = slugify(this.artist || "");
  }
});

concertSchema.index({ concertId: 1 }, { unique: true });
concertSchema.index({ "youtube.videoId": 1 }, { unique: true });
concertSchema.index({ artist: 1 });
concertSchema.index({ publishedAt: -1 });

const Concert = model("Concert", concertSchema);

module.exports = Concert;
