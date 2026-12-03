const { Schema, model } = require("mongoose");

const counterSchema = new Schema(
  {
    _id: {
      type: String,
      required: [true, "Counter ID is required."],
    },
    sequenceValue: {
      type: Number,
      required: [true, "Counter sequence value is required."],
      min: [0, "Counter sequence value cannot be negative."],
      validate: {
        validator: Number.isInteger,
        message: "Counter sequence value must be an integer.",
      },
    },
  },
  {
    collection: "counters",
  },
);

const Counter = model("Counter", counterSchema);

module.exports = Counter;
