import express from "express";
import Product from "../models/products.js";
import { isId } from "../lib/validate.js";

const router = express.Router();

// All products (public).
router.get("/get", async (req, res) => {
  try {
    const products = await Product.find().sort({ createdAt: 1 }).lean();
    res.status(200).json(products);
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
    const product = await Product.findById(productId).lean();
    if (!product) {
      return res.status(404).json({ message: "Product not found." });
    }
    res.status(200).json(product);
  } catch (err) {
    res.status(500).json({ message: "Could not load product." });
  }
});

export default router;
