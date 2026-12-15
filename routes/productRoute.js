import express from "express";
import { query } from "../lib/db.js";
import { toProduct } from "../lib/serialize.js";
import { isId } from "../lib/validate.js";

const router = express.Router();

// All products (public).
router.get("/get", async (req, res) => {
  try {
    const { rows } = await query("SELECT * FROM products ORDER BY created_at, id");
    res.status(200).json(rows.map(toProduct));
  } catch (err) {
    res.status(500).json({ message: "Could not load products." });
  }
});

// One product by id (public).
router.get("/:productId", async (req, res) => {
  const { productId } = req.params;
  if (!isId(productId)) {
    return res.status(400).json({ message: "Invalid product id." });
  }
  try {
    const { rows } = await query("SELECT * FROM products WHERE id = $1", [productId]);
    if (!rows.length) {
      return res.status(404).json({ message: "Product not found." });
    }
    res.status(200).json(toProduct(rows[0]));
  } catch (err) {
    res.status(500).json({ message: "Could not load product." });
  }
});

export default router;
