const assert = require("node:assert/strict");
const test = require("node:test");

const slugify = require("../utils/slugify");

test("removes diacritics and normalizes case", () => {
  assert.equal(slugify("Beyoncé: Niño"), "beyonce-nino");
});

test("removes apostrophes without creating a hyphen", () => {
  assert.equal(
    slugify("Richard O'Brien's 'The Rocky Horror Show'"),
    "richard-obriens-the-rocky-horror-show",
  );
});

test("replaces punctuation and spaces with compact hyphens", () => {
  assert.equal(slugify("  A---B / C!  "), "a-b-c");
});

test("returns an empty slug for an empty string", () => {
  assert.equal(slugify(""), "");
});

test("rejects non-string input", () => {
  assert.throws(() => slugify(null), TypeError);
});
