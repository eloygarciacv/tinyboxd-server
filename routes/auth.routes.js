const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");

const router = require("express").Router();

const { verifyToken } = require("../middlewares/auth.middlewares");
const User = require("../models/User.model");
const {
  isReservedUsername,
  isValidEmail,
  isValidUsername,
  normalizeEmail,
  normalizeUsername,
} = require("../utils/user-validation");

const PASSWORD_PATTERN = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)\S{6,20}$/;

function getRequestBody(body) {
  return body && typeof body === "object" && !Array.isArray(body) ? body : {};
}

function isDuplicateKeyError(error) {
  return error?.code === 11000;
}

function duplicateKeyMessage(error) {
  const duplicateField = Object.keys(error.keyPattern || {})[0];

  if (duplicateField === "username") {
    return "Username is already in use.";
  }

  return "Email is already registered.";
}

// POST "/api/auth/create-account" => receive the user credentials and create the user document.
router.post("/create-account", async (req, res, next) => {
  const body = getRequestBody(req.body);
  const email = normalizeEmail(body.email);
  const username = normalizeUsername(body.username);
  const { password } = body;

  if (!email || !username || typeof password !== "string" || !password) {
    res
      .status(400)
      .json({ message: "Email, username and password are required." });
    return;
  }

  if (!isValidEmail(email)) {
    res.status(400).json({ message: "Please provide a valid email address." });
    return;
  }

  if (!isValidUsername(username)) {
    const message = isReservedUsername(username)
      ? "That username is reserved."
      : "Username must be 3-30 characters and use letters, numbers, hyphens or underscores.";

    res.status(400).json({ message });
    return;
  }

  if (!PASSWORD_PATTERN.test(password)) {
    res.status(400).json({
      message:
        "Password must be 6-20 characters with at least one uppercase letter, one lowercase letter and one number.",
    });
    return;
  }

  try {
    const [emailUser, usernameUser] = await Promise.all([
      User.findOne({ email }).select("_id"),
      User.findOne({ username }).select("_id"),
    ]);

    if (emailUser) {
      res.status(409).json({ message: "Email is already registered." });
      return;
    }

    if (usernameUser) {
      res.status(409).json({ message: "Username is already in use." });
      return;
    }

    const passwordHash = await bcrypt.hash(password, 12);

    await User.create({
      email,
      passwordHash,
      username,
    });

    res.status(201).json({ message: "User created." });
  } catch (error) {
    if (isDuplicateKeyError(error)) {
      res.status(409).json({ message: duplicateKeyMessage(error) });
      return;
    }

    next(error);
  }
});

// POST "/api/auth/sign-in" => receive the user credentials to authenticate the user. Also create and send the Auth Token.
router.post("/sign-in", async (req, res, next) => {
  const body = getRequestBody(req.body);
  const email = normalizeEmail(body.email);
  const { password } = body;

  if (!email || typeof password !== "string" || !password) {
    res.status(400).json({ message: "Email and password are required." });
    return;
  }

  if (!isValidEmail(email)) {
    res.status(400).json({ message: "Please provide a valid email address." });
    return;
  }

  try {
    const foundUser = await User.findOne({ email }).select("+passwordHash");

    if (!foundUser?.passwordHash) {
      res.status(401).json({ message: "Invalid email or password." });
      return;
    }

    const isPasswordCorrect = await bcrypt.compare(
      password,
      foundUser.passwordHash,
    );

    if (!isPasswordCorrect) {
      res.status(401).json({ message: "Invalid email or password." });
      return;
    }

    const payload = {
      _id: foundUser._id,
      email: foundUser.email,
      username: foundUser.username,
      role: foundUser.role,
    };

    const authToken = jwt.sign(payload, process.env.TOKEN_SECRET, {
      expiresIn: "7d",
    });

    res.status(200).json({ authToken, payload });
  } catch (error) {
    next(error);
  }
});

// GET "/api/auth/verify" => receiving and validating the Auth Token and sending the user info to the frontend.
router.get("/verify", verifyToken, (req, res) => {
  res.status(200).json(req.payload);
});

module.exports = router;
