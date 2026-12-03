try {
  process.loadEnvFile();
} catch (error) {
  if (error.code !== "ENOENT") {
    throw error;
  }
}

const fs = require("node:fs/promises");
const path = require("node:path");
const mongoose = require("mongoose");
const Concert = require("../models/Concert.model");
const Counter = require("../models/Counter.model");
const slugify = require("../utils/slugify");

const COUNTER_ID = "concertId";
const DEFAULT_CATALOG_PATH = path.resolve(__dirname, "../../db.json");

function parseArgs(argv) {
  const options = {
    file: DEFAULT_CATALOG_PATH,
    dryRun: false,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];

    if (argument === "--dry-run") {
      options.dryRun = true;
    } else if (argument === "--file") {
      index += 1;
      if (!argv[index]) {
        throw new Error("--file requires a path.");
      }
      options.file = path.resolve(process.cwd(), argv[index]);
    } else if (argument.startsWith("--file=")) {
      options.file = path.resolve(process.cwd(), argument.slice(7));
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else {
      throw new Error(`Unknown option: ${argument}`);
    }
  }

  return options;
}

function isNonEmptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function parseCount(value, fieldName) {
  const parsedValue = Number(value);
  if (!Number.isSafeInteger(parsedValue) || parsedValue < 0) {
    throw new Error(`${fieldName} must be a non-negative integer.`);
  }
  return parsedValue;
}

function parseUrl(value, fieldName) {
  if (!isNonEmptyString(value)) {
    throw new Error(`${fieldName} must be a non-empty URL.`);
  }

  try {
    const parsedUrl = new URL(value.trim());
    if (!["http:", "https:"].includes(parsedUrl.protocol)) {
      throw new Error();
    }
    return parsedUrl.toString();
  } catch {
    throw new Error(`${fieldName} must be a valid HTTP(S) URL.`);
  }
}

function parsePublishedAt(value) {
  if (!isNonEmptyString(value) && !(value instanceof Date)) {
    throw new Error("publishedAt must be a valid date.");
  }

  const publishedAt = new Date(value);
  if (Number.isNaN(publishedAt.getTime())) {
    throw new Error("publishedAt must be a valid date.");
  }
  return publishedAt;
}

function normalizeThumbnail(value, videoId) {
  if (value === null || value === undefined) {
    return {
      thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/maxresdefault.jpg`,
      usedFallback: true,
    };
  }

  return {
    thumbnailUrl: parseUrl(value, "thumbnail"),
    usedFallback: false,
  };
}

function normalizeItem(item, index) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    throw new Error(`Item ${index + 1} must be an object.`);
  }
  if (!isNonEmptyString(item.videoId)) {
    throw new Error(`Item ${index + 1} has an invalid videoId.`);
  }
  if (!isNonEmptyString(item.title)) {
    throw new Error(`Item ${index + 1} has an invalid title.`);
  }
  if (typeof item.description !== "string") {
    throw new Error(`Item ${index + 1} has an invalid description.`);
  }

  const videoId = item.videoId.trim();
  const thumbnail = normalizeThumbnail(item.thumbnail, videoId);
  const publishedAt = parsePublishedAt(item.publishedAt);

  return {
    record: {
      artist: item.title.trim(),
      slug: slugify(item.title.trim()),
      description: item.description.trim(),
      publishedAt,
      thumbnailUrl: thumbnail.thumbnailUrl,
      youtube: {
        videoId,
        viewCount: parseCount(item.viewCount, "viewCount"),
        likeCount: parseCount(item.likeCount, "likeCount"),
        lastSyncedAt: new Date(),
      },
    },
    usedThumbnailFallback: thumbnail.usedFallback,
  };
}

function normalizeCatalog(catalog) {
  if (!Array.isArray(catalog)) {
    throw new Error("Catalog JSON must contain an array.");
  }

  const validRecords = [];
  const rejectedRecords = [];
  let thumbnailFallbacks = 0;

  catalog.forEach((item, index) => {
    try {
      const normalizedItem = normalizeItem(item, index);
      validRecords.push(normalizedItem.record);
      if (normalizedItem.usedThumbnailFallback) {
        thumbnailFallbacks += 1;
      }
    } catch (error) {
      rejectedRecords.push({
        index: index + 1,
        reason: error.message,
      });
    }
  });

  validRecords.sort((left, right) => {
    const publishedAtDifference = left.publishedAt - right.publishedAt;
    if (publishedAtDifference !== 0) {
      return publishedAtDifference;
    }
    return left.youtube.videoId.localeCompare(right.youtube.videoId);
  });

  const videoIds = new Set();
  const duplicateVideoIds = [];
  validRecords.forEach((record) => {
    if (videoIds.has(record.youtube.videoId)) {
      duplicateVideoIds.push(record.youtube.videoId);
    }
    videoIds.add(record.youtube.videoId);
  });

  if (duplicateVideoIds.length > 0) {
    duplicateVideoIds.forEach((videoId) => {
      rejectedRecords.push({
        index: null,
        reason: `Duplicate videoId: ${videoId}.`,
      });
    });
    const duplicateSet = new Set(duplicateVideoIds);
    return {
      records: validRecords.filter(
        (record) => !duplicateSet.has(record.youtube.videoId),
      ),
      rejectedRecords,
      thumbnailFallbacks,
    };
  }

  return {
    records: validRecords,
    rejectedRecords,
    thumbnailFallbacks,
  };
}

async function readCatalog(filePath) {
  const fileContents = await fs.readFile(filePath, "utf8");
  let catalog;
  try {
    catalog = JSON.parse(fileContents);
  } catch (error) {
    throw new Error(`Catalog JSON is invalid: ${error.message}`);
  }
  if (Array.isArray(catalog)) {
    return catalog;
  }
  if (catalog && Array.isArray(catalog.items)) {
    return catalog.items;
  }
  throw new Error("Catalog JSON must contain an array or an items array.");
}

async function ensureCounter() {
  await Counter.updateOne(
    { _id: COUNTER_ID },
    { $setOnInsert: { sequenceValue: 0 } },
    { upsert: true, runValidators: true },
  );
}

async function setCounterAtLeast(sequenceValue) {
  await Counter.updateOne(
    { _id: COUNTER_ID },
    { $max: { sequenceValue } },
    { runValidators: true },
  );
}

async function allocateConcertId() {
  const counter = await Counter.findOneAndUpdate(
    { _id: COUNTER_ID },
    { $inc: { sequenceValue: 1 } },
    { new: true, runValidators: true },
  ).lean();

  if (!counter) {
    throw new Error("Could not allocate a concertId from the counter.");
  }
  return counter.sequenceValue;
}

async function importRecords(records) {
  const videoIds = records.map((record) => record.youtube.videoId);
  const existingConcerts = await Concert.find({
    "youtube.videoId": { $in: videoIds },
  })
    .select("concertId youtube.videoId")
    .lean();
  const existingByVideoId = new Map(
    existingConcerts.map((concert) => [concert.youtube.videoId, concert]),
  );
  const existingIds = existingConcerts.map((concert) => concert.concertId);
  const highestExistingId =
    existingIds.length > 0 ? Math.max(...existingIds) : 0;

  await ensureCounter();
  await setCounterAtLeast(highestExistingId);

  let inserted = 0;
  let updated = 0;
  let highestAssignedId = highestExistingId;

  for (const record of records) {
    const videoId = record.youtube.videoId;
    const existingConcert = existingByVideoId.get(videoId);
    const concertId = existingConcert
      ? existingConcert.concertId
      : await allocateConcertId();

    highestAssignedId = Math.max(highestAssignedId, concertId);
    const update = { $set: record };
    if (!existingConcert) {
      update.$setOnInsert = { concertId };
    }

    const result = await Concert.updateOne(
      { "youtube.videoId": videoId },
      update,
      { upsert: true, runValidators: true, setDefaultsOnInsert: true },
    );

    if (result.upsertedCount === 1) {
      inserted += 1;
    } else {
      updated += 1;
    }
  }

  await setCounterAtLeast(highestAssignedId);

  return { inserted, updated, highestAssignedId };
}

async function getIntegritySummary() {
  const [count, bounds, missingFields, counter] = await Promise.all([
    Concert.countDocuments(),
    Concert.aggregate([
      {
        $group: {
          _id: null,
          min: { $min: "$concertId" },
          max: { $max: "$concertId" },
        },
      },
    ]),
    Concert.countDocuments({
      $or: [
        { artist: { $exists: false } },
        { slug: { $exists: false } },
        { publishedAt: { $exists: false } },
        { "youtube.videoId": { $exists: false } },
      ],
    }),
    Counter.findById(COUNTER_ID).select("sequenceValue").lean(),
  ]);

  return {
    count,
    minConcertId: bounds[0]?.min ?? null,
    maxConcertId: bounds[0]?.max ?? null,
    missingRequiredFields: missingFields,
    counterSequenceValue: counter?.sequenceValue ?? null,
  };
}

function printHelp() {
  console.log(
    [
      "Usage: npm run db:import:concerts -- [--file path] [--dry-run]",
      "",
      "The default file is ../db.json relative to the server directory.",
      "The importer never deletes existing concerts.",
    ].join("\n"),
  );
}

async function run(options) {
  const catalog = await readCatalog(options.file);
  const normalized = normalizeCatalog(catalog);
  const summary = {
    file: options.file,
    dryRun: options.dryRun,
    read: catalog.length,
    valid: normalized.records.length,
    rejected: normalized.rejectedRecords.length,
    thumbnailFallbacks: normalized.thumbnailFallbacks,
    rejectedRecords: normalized.rejectedRecords,
    inserted: 0,
    updated: 0,
    idRange: {
      min: normalized.records.length > 0 ? 1 : null,
      max: normalized.records.length,
    },
  };

  if (normalized.rejectedRecords.length > 0) {
    throw new Error(
      `Catalog validation failed for ${normalized.rejectedRecords.length} record(s).`,
    );
  }

  if (options.dryRun) {
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  }

  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required to import the catalog.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  try {
    const importResult = await importRecords(normalized.records);
    const integrity = await getIntegritySummary();
    Object.assign(summary, {
      inserted: importResult.inserted,
      updated: importResult.updated,
      idRange: {
        min: integrity.minConcertId,
        max: integrity.maxConcertId,
      },
      integrity,
    });
    console.log(JSON.stringify(summary, null, 2));
    return summary;
  } finally {
    await mongoose.disconnect();
  }
}

if (require.main === module) {
  run(parseArgs(process.argv.slice(2)))
    .then((summary) => {
      if (summary) {
        return undefined;
      }
      printHelp();
      return undefined;
    })
    .catch((error) => {
      console.error(`Concert import failed: ${error.message}`);
      process.exitCode = 1;
    });
}

module.exports = {
  normalizeCatalog,
  normalizeItem,
  parseArgs,
  readCatalog,
  run,
};
