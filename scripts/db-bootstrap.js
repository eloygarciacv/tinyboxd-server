try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

const mongoose = require("mongoose");
const User = require("../models/User.model");
const Concert = require("../models/Concert.model");
const Counter = require("../models/Counter.model");
const Log = require("../models/Log.model");
const Review = require("../models/Review.model");
const ReviewLike = require("../models/ReviewLike.model");
const Activity = require("../models/Activity.model");
const DailyRecommendation = require("../models/DailyRecommendation.model");

const models = {
  users: User,
  concerts: Concert,
  counters: Counter,
  logs: Log,
  reviews: Review,
  reviewLikes: ReviewLike,
  activities: Activity,
  dailyRecommendations: DailyRecommendation,
};

function formatIndexes(indexes) {
  return indexes.map(({ name, key, unique }) => ({
    name,
    key,
    ...(unique ? { unique } : {}),
  }));
}

async function bootstrap() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required to bootstrap the database.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all(
    Object.values(models).map((currentModel) => currentModel.init()),
  );

  const collections = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();
  const collectionNames = collections.map(({ name }) => name).sort();
  const indexEntries = await Promise.all(
    Object.entries(models).map(async ([collectionName, currentModel]) => [
      collectionName,
      formatIndexes(await currentModel.listIndexes()),
    ]),
  );

  console.log(
    JSON.stringify(
      {
        database: mongoose.connection.name,
        collections: collectionNames,
        indexes: Object.fromEntries(indexEntries),
      },
      null,
      2,
    ),
  );
}

if (require.main === module) {
  bootstrap()
    .catch((error) => {
      console.error("Database bootstrap failed:", error.message);
      process.exitCode = 1;
    })
    .finally(async () => {
      if (mongoose.connection.readyState !== 0) {
        await mongoose.disconnect();
      }
    });
}

module.exports = bootstrap;
