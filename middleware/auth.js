import jwt from "jsonwebtoken";
import config from "../lib/config.js";

// Verifies `Authorization: Bearer <token>` and sets req.user = { userId, email }.
export const authenticate = (req, res, next) => {
  const header = req.header("Authorization") || "";
  const token = header.replace(/^Bearer\s+/i, "").trim();
  if (!token) {
    return res.status(401).json({ message: "Please log in to continue." });
  }
  try {
    req.user = jwt.verify(token, config.jwtSecret);
    next();
  } catch {
    return res
      .status(401)
      .json({ message: "Your session has expired. Please log in again." });
  }
};

// Ensures the logged-in user only touches their own data. Looks for the user id
// in the route params first, then in the request body.
export const requireSelf = (req, res, next) => {
  const requested = req.params.userId || req.body?.userId;
  if (!requested || String(requested) !== String(req.user.userId)) {
    return res.status(403).json({ message: "You can only access your own account." });
  }
  next();
};

export default authenticate;
