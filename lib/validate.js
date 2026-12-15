export const isId = (id) => typeof id === "string" && /^[a-f0-9]{24}$/i.test(id);
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[0-9]{10}$/;
export const PAYMENT_METHODS = ["cash", "upi", "card"];
