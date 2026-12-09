import express from "express";
import Subscriber from "../models/subscriber.js";
import { EMAIL_RE } from "../lib/validate.js";

const router = express.Router();

router.post("/subscribe", async (req, res) => {
  const email = req.body.email?.trim().toLowerCase();
  if (!email || !EMAIL_RE.test(email)) {
    return res.status(400).json({ message: "Please enter a valid email address." });
  }
  try {
    const existing = await Subscriber.findOne({ email });
    if (existing) {
      return res.status(200).json({ message: "You're already subscribed." });
    }
    await Subscriber.create({ email });
    res.status(201).json({ message: "Thanks for subscribing!" });
  } catch (error) {
    res.status(500).json({ message: "Could not subscribe right now." });
  }
});

export default router;
