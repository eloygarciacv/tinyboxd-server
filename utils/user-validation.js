const RESERVED_USERNAMES = new Set([
  "sign-in",
  "create-account",
  "today",
  "archive",
  "activity",
]);

const USERNAME_PATTERN = /^[a-z0-9]+(?:[-_][a-z0-9]+)*$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_MIN_LENGTH = 3;
const USERNAME_MAX_LENGTH = 30;

function normalizeUsername(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

function normalizeEmail(value) {
  return typeof value === "string" ? value.trim().toLowerCase() : value;
}

function isReservedUsername(value) {
  return RESERVED_USERNAMES.has(normalizeUsername(value));
}

function isValidUsername(value) {
  const username = normalizeUsername(value);

  return Boolean(
    typeof username === "string" &&
    username.length >= USERNAME_MIN_LENGTH &&
    username.length <= USERNAME_MAX_LENGTH &&
    USERNAME_PATTERN.test(username) &&
    !isReservedUsername(username),
  );
}

function isValidEmail(value) {
  const email = normalizeEmail(value);

  return Boolean(
    typeof email === "string" &&
    email.length <= 254 &&
    EMAIL_PATTERN.test(email),
  );
}

module.exports = {
  EMAIL_PATTERN,
  RESERVED_USERNAMES,
  USERNAME_MAX_LENGTH,
  USERNAME_MIN_LENGTH,
  isReservedUsername,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
};
