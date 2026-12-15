import express from "express";
import { query } from "../lib/db.js";
import { EMAIL_RE } from "../lib/validate.js";

const router = express.Router();

router.post("/subscribe", async (req, res) => {
  const email = req.body.email?.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) {
    return res.status(400).json({ message: "Please enter a valid email address." });
  }
  try {
    const { rowCount } = await query(
      "INSERT INTO subscribers (email) VALUES ($1) ON CONFLICT (email) DO NOTHING",
      [email]
    );
    if (rowCount === 0) {
      return res.status(200).json({ message: "You're already subscribed." });
    }
    res.status(201).json({ message: "Thanks for subscribing!" });
  } catch (error) {
    res.status(500).json({ message: "Could not subscribe right now." });
  }
});

export default router;
