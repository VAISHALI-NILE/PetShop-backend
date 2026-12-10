import mongoose from "mongoose";

export const isId = (id) => mongoose.Types.ObjectId.isValid(id);
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[0-9]{10}$/;
export const PAYMENT_METHODS = ["cash", "upi", "card"];
