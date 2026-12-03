const jwt = require("jsonwebtoken");

function verifyToken(req, res, next) {
  try {
    const authorization = req.get("authorization");

    if (!authorization || !authorization.startsWith("Bearer ")) {
      throw new Error("Missing bearer token");
    }

    const authToken = authorization.slice("Bearer ".length).trim();

    if (!authToken) {
      throw new Error("Missing bearer token");
    }

    const payload = jwt.verify(authToken, process.env.TOKEN_SECRET);

    req.payload = payload;

    next();
  } catch (error) {
    res.status(401).json({ message: "Token not valid or doesn't exist" });
  }
}

function verifyAdmin(req, res, next) {
  if (req.payload.role === "admin") {
    next();
  } else {
    res.status(401).json({ message: "Route only for admins" });
  }
}

module.exports = {
  verifyToken,
  verifyAdmin,
};
