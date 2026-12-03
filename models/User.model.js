const { Schema, model } = require("mongoose");
const {
  isValidUsername,
  normalizeUsername,
} = require("../utils/user-validation");

const userSchema = new Schema(
  {
    email: {
      type: String,
      required: [true, "Email is required."],
      unique: true,
      lowercase: true,
      trim: true,
    },
    passwordHash: {
      type: String,
      required: [true, "Password hash is required."],
      select: false,
    },
    username: {
      type: String,
      required: [true, "Username is required."],
      unique: true,
      trim: true,
      lowercase: true,
      minlength: [3, "Username must be at least 3 characters long."],
      maxlength: [30, "Username must be at most 30 characters long."],
      set: normalizeUsername,
      validate: {
        validator: isValidUsername,
        message:
          "Username may contain lowercase letters, numbers, hyphens and underscores, and cannot be reserved.",
      },
    },
    role: {
      type: String,
      enum: ["user", "admin"],
      default: "user",
    },
  },
  {
    // this second object adds extra properties: `createdAt` and `updatedAt`
    timestamps: true,
  },
);

const User = model("User", userSchema);

module.exports = User;
