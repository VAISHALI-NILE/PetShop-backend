import express from "express";
import User from "../models/user.js";
import jwt from "jsonwebtoken";
import bcrypt from "bcrypt";
import config from "../lib/config.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { EMAIL_RE, PHONE_RE } from "../lib/validate.js";

const router = express.Router();
const MIN_PASSWORD = 6;

// Never send the password hash to the browser.
const publicUser = (user) => ({
  _id: user._id,
  name: user.name,
  email: user.email,
  phone: user.phone,
  address: user.address,
  createdAt: user.createdAt,
});

// SIGN-UP
router.post("/sign-up", async (req, res) => {
  const name = req.body.name?.trim();
  const email = req.body.email?.trim().toLowerCase();
  const { password } = req.body;
  const phone = req.body.phone ? String(req.body.phone).trim() : undefined;
  const address = req.body.address?.trim();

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
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res
        .status(409)
        .json({ message: "An account with this email already exists." });
    }
    const hashedPassword = await bcrypt.hash(password, 10);
    await new User({ name, email, password: hashedPassword, address, phone }).save();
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
    const user = await User.findOne({ email });
    if (!user) {
      return res.status(404).json({ message: "No account found with this email." });
    }
    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Password is incorrect" });
    }
    const token = jwt.sign({ userId: user._id, email: user.email }, config.jwtSecret, {
      expiresIn: config.jwtExpiresIn,
    });
    res.status(200).json({
      message: "Login Successful",
      token,
      userId: user._id,
      name: user.name,
    });
  } catch (error) {
    res.status(500).json({ message: "Could not log in." });
  }
});

// Profile (own account only)
router.get("/:userId", authenticate, requireSelf, async (req, res) => {
  try {
    const user = await User.findById(req.params.userId);
    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }
    res.json(publicUser(user));
  } catch (err) {
    res.status(500).json({ message: "Server error" });
  }
});

// Update name / phone / address
router.put("/:userId", authenticate, requireSelf, async (req, res) => {
  const updates = {};
  if (req.body.name !== undefined) {
    const name = String(req.body.name).trim();
    if (!name) return res.status(400).json({ message: "Name cannot be empty." });
    updates.name = name;
  }
  if (req.body.phone !== undefined) {
    const phone = String(req.body.phone).trim();
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({ message: "Phone number must be 10 digits." });
    }
    updates.phone = phone;
  }
  if (req.body.address !== undefined) {
    updates.address = String(req.body.address).trim();
  }
  try {
    const user = await User.findByIdAndUpdate(req.params.userId, updates, {
      new: true,
      runValidators: true,
    });
    if (!user) return res.status(404).json({ message: "User not found" });
    res.json({ message: "Details updated.", user: publicUser(user) });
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
    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: "User not found" });
    const ok = await bcrypt.compare(currentPassword, user.password);
    if (!ok) {
      return res.status(400).json({ message: "Current password is incorrect." });
    }
    user.password = await bcrypt.hash(newPassword, 10);
    await user.save();
    res.json({ message: "Password changed." });
  } catch (err) {
    res.status(500).json({ message: "Could not change password." });
  }
});

export default router;
