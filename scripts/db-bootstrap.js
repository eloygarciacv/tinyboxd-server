try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

const mongoose = require("mongoose");
const Concert = require("../models/Concert.model");
const Counter = require("../models/Counter.model");

async function bootstrap() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required to bootstrap the database.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  await Promise.all([Concert.init(), Counter.init()]);

  const collections = await mongoose.connection.db
    .listCollections({}, { nameOnly: true })
    .toArray();
  const collectionNames = collections.map(({ name }) => name).sort();
  const [concertIndexes, counterIndexes] = await Promise.all([
    Concert.listIndexes(),
    Counter.listIndexes(),
  ]);

  console.log(
    JSON.stringify(
      {
        database: mongoose.connection.name,
        collections: collectionNames,
        indexes: {
          concerts: concertIndexes.map(({ name, key, unique }) => ({
            name,
            key,
            ...(unique ? { unique } : {}),
          })),
          counters: counterIndexes.map(({ name, key, unique }) => ({
            name,
            key,
            ...(unique ? { unique } : {}),
          })),
        },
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
