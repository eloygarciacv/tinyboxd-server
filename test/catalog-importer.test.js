const test = require("node:test");
const assert = require("node:assert/strict");
const { normalizeCatalog } = require("../scripts/import-concerts");

test("normalizes catalog fields and uses a fallback for missing thumbnails", () => {
  const { records, rejectedRecords, thumbnailFallbacks } = normalizeCatalog([
    {
      id: "ignored-id",
      videoId: "video-1",
      title: "Beyonce",
      description: "A Tiny Desk concert.",
      thumbnail: null,
      publishedAt: "2020-01-02T00:00:00.000Z",
      viewCount: "123",
      likeCount: "45",
    },
  ]);

  assert.equal(rejectedRecords.length, 0);
  assert.equal(thumbnailFallbacks, 1);
  assert.equal(records[0].artist, "Beyonce");
  assert.equal(records[0].slug, "beyonce");
  assert.equal(records[0].concertId, undefined);
  assert.equal(records[0].youtube.viewCount, 123);
  assert.equal(records[0].youtube.likeCount, 45);
  assert.equal(
    records[0].thumbnailUrl,
    "https://i.ytimg.com/vi/video-1/maxresdefault.jpg",
  );
});

test("rejects malformed catalog records", () => {
  const { records, rejectedRecords } = normalizeCatalog([
    {
      videoId: "video-1",
      title: "Artist",
      description: "Description",
      thumbnail: "not-a-url",
      publishedAt: "2020-01-02",
      viewCount: "10",
      likeCount: "5",
    },
  ]);

  assert.equal(records.length, 0);
  assert.equal(rejectedRecords.length, 1);
  assert.match(rejectedRecords[0].reason, /valid HTTP/);
});
