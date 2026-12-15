import express from "express";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import config from "../lib/config.js";
import { query, newId } from "../lib/db.js";
import { toUser } from "../lib/serialize.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { EMAIL_RE, PHONE_RE } from "../lib/validate.js";

const router = express.Router();
const MIN_PASSWORD = 6;

// SIGN-UP
router.post("/sign-up", async (req, res) => {
  const name = req.body.name?.trim();
  const email = req.body.email?.trim().toLowerCase();
  const { password } = req.body;
  const phone = req.body.phone ? String(req.body.phone).trim() : null;
  const address = req.body.address?.trim() || null;

  if (!name || !email || !password) {
    return res.status(400).json({ message: "Name, email and password are required." });
  }
  if (!EMAIL_RE.test(email)) {
    return res.status(400).json({ message: "Please enter a valid email address." });
  }
  if (password.length < MIN_PASSWORD) {
    return res
      .status(400)
      .json({ message: `Password must be at least ${MIN_PASSWORD} characters.` });
  }
  if (phone && !PHONE_RE.test(phone)) {
    return res.status(400).json({ message: "Phone number must be 10 digits." });
  }

  try {
    const hashedPassword = await bcrypt.hash(password, 10);
    const { rowCount } = await query(
      `INSERT INTO users (id, name, email, password, address, phone)
       VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (email) DO NOTHING`,
      [newId(), name, email, hashedPassword, address, phone]
    );
    if (rowCount === 0) {
      return res
        .status(409)
        .json({ message: "An account with this email already exists." });
    }
    res.status(201).json({ message: "User Created Successfully" });
  } catch (error) {
    res.status(500).json({ message: "Could not create the account." });
  }
});

// LOGIN
router.post("/login", async (req, res) => {
  const email = req.body.email?.trim().toLowerCase();
  const { password } = req.body;
  if (!email || !password) {
    return res.status(400).json({ message: "Email and password are required." });
  }

  try {
    const { rows } = await query("SELECT * FROM users WHERE email = $1", [email]);
    const user = rows[0];
    if (!user) {
      return res.status(404).json({ message: "No account found with this email." });
    }
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Password is incorrect" });
    }
    const token = jwt.sign({ userId: user.id, email: user.email }, config.jwtSecret, {
      expiresIn: config.jwtExpiresIn,
    });
    res.status(200).json({
      message: "Login Successful",
      token,
      userId: user.id,
      name: user.name,
    });
  } catch (error) {
    res.status(500).json({ message: "Could not log in." });
  }
});

// Profile (own account only)
router.get("/:userId", authenticate, requireSelf, async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM users WHERE id = $1", [req.params.userId]);
    if (!rows.length) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json(toUser(rows[0]));
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

// Update name / phone / address
router.put("/:userId", authenticate, requireSelf, async (req, res) => {
  const sets = [];
  const values = [];
  const set = (column, value) => {
    values.push(value);
    sets.push(`${column} = $${values.length}`);
  };
  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name) return res.status(400).json({ message: "Name cannot be empty." });
    set("name", name);
  }
  if (req.body.phone !== undefined) {
    const phone = String(req.body.phone).trim();
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({ message: "Phone number must be 10 digits." });
    }
    set("phone", phone);
  }
  if (req.body.address !== undefined) {
    set("address", String(req.body.address).trim());
  }
  try {
    values.push(req.params.userId);
    const { rows } = await query(
      `UPDATE users SET ${[...sets, "updated_at = now()"].join(", ")}
       WHERE id = $${values.length} RETURNING *`,
      values
    );
    if (!rows.length) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Details updated.", user: toUser(rows[0]) });
  } catch (err) {
    res.status(500).json({ message: "Could not update details." });
  }
});

// Change password
router.put("/:userId/password", authenticate, requireSelf, async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  if (!currentPassword || !newPassword) {
    return res
      .status(400)
      .json({ message: "Current and new password are required." });
  }
  if (newPassword.length < MIN_PASSWORD) {
    return res
      .status(400)
      .json({ message: `New password must be at least ${MIN_PASSWORD} characters.` });
  }
  try {
    const { rows } = await query("SELECT password FROM users WHERE id = $1", [req.params.userId]);
    if (!rows.length) return res.status(404).json({ message: "User not found" });
    const ok = await bcrypt.compare(currentPassword, rows[0].password);
    if (!ok) {
      return res.status(400).json({ message: "Current password is incorrect." });
    }
    await query("UPDATE users SET password = $1, updated_at = now() WHERE id = $2", [
      await bcrypt.hash(newPassword, 10),
      req.params.userId,
    ]);
    res.json({ message: "Password changed." });
  } catch (err) {
    res.status(500).json({ message: "Could not change password." });
  }
});

export default router;
