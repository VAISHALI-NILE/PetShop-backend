import express from "express";
import Cart from "../models/cart.js";
import Product from "../models/products.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { isId } from "../lib/validate.js";
import { summarize, unitPrice, DELIVERY_CHARGE } from "../lib/pricing.js";

const router = express.Router();

// Every cart route acts on the logged-in user's own cart.
router.use(authenticate);

const sameLine = (item, productId, size) =>
  item.productId.toString() === String(productId) &&
  (size === undefined || (item.size || "") === (size || ""));

// Cart document + product details + server-computed totals.
async function cartResponse(cart, userId) {
  if (!cart) {
    return {
      userId,
      products: [],
      items: [],
      total_amount: 0,
      delivery_charges: DELIVERY_CHARGE,
      summary: summarize([]),
    };
  }
  const ids = cart.products.map((p) => p.productId);
  const products = await Product.find({ _id: { $in: ids } }).lean();
  const byId = new Map(products.map((p) => [p._id.toString(), p]));

  const items = [];
  const lines = [];
  for (const line of cart.products) {
    const product = byId.get(line.productId.toString());
    if (!product) continue; // product was deleted from the catalogue
    lines.push({ product, quantity: line.quantity });
    items.push({
      productId: product._id,
      quantity: line.quantity,
      size: line.size || "",
      name: product.name,
      image: product.image,
      category: product.category,
      price: product.price,
      discount: product.discount || 0,
      unitPrice: unitPrice(product),
      stock: product.stock,
    });
  }
  const summary = summarize(lines);
  return { ...cart.toObject(), items, summary };
}

async function save(cart) {
  // Keep the stored total in step with the computed one.
  const products = await Product.find({
    _id: { $in: cart.products.map((p) => p.productId) },
  }).lean();
  const byId = new Map(products.map((p) => [p._id.toString(), p]));
  const lines = cart.products
    .map((l) => ({ product: byId.get(l.productId.toString()), quantity: l.quantity }))
    .filter((l) => l.product);
  cart.total_amount = summarize(lines).subtotal;
  return cart.save();
}

// Get the user's cart (an empty cart is a normal 200 response)
router.get("/:userId", requireSelf, async (req, res) => {
  try {
    const { userId } = req.params;
    const cart = await Cart.findOne({ userId });
    res.status(200).json({ cart: await cartResponse(cart, userId) });
  } catch (error) {
    res.status(500).json({ message: "Could not load your cart." });
  }
});

// Add product to cart
router.post("/add", requireSelf, async (req, res) => {
  try {
    const { userId, productId } = req.body;
    const size = req.body.size ? String(req.body.size) : "";
    const quantity = parseInt(req.body.quantity, 10);

    if (!isId(productId) || !Number.isInteger(quantity) || quantity < 1) {
      return res
        .status(400)
        .json({ message: "A valid product and quantity are required." });
    }
    const product = await Product.findById(productId);
    if (!product) {
      return res.status(404).json({ message: "Product not found." });
    }
    const sizes = product.sizes || [];
    if (sizes.length && !sizes.includes(size)) {
      return res.status(400).json({ message: "Please choose a size." });
    }
    if (!sizes.length && size) {
      return res.status(400).json({ message: "This product has no sizes." });
    }

    let cart = await Cart.findOne({ userId });
    if (!cart) cart = new Cart({ userId, products: [] });

    const inCart = cart.products
      .filter((p) => p.productId.toString() === productId)
      .reduce((n, p) => n + p.quantity, 0);
    if (inCart + quantity > product.stock) {
      const left = Math.max(product.stock - inCart, 0);
      return res.status(400).json({
        message:
          left > 0
            ? `Only ${left} more can be added (stock limit).`
            : "You already have all available stock of this item in your cart.",
      });
    }

    const existing = cart.products.find((p) => sameLine(p, productId, size));
    if (existing) existing.quantity += quantity;
    else cart.products.push({ productId, quantity, size });

    const updatedCart = await save(cart);
    res.status(201).json({
      message: "Product added to cart successfully.",
      cart: await cartResponse(updatedCart, userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not add to cart." });
  }
});

// Update quantity of one cart line. Body: { quantity, size? }
router.put("/update/:userId/:productId", requireSelf, async (req, res) => {
  try {
    const { userId, productId } = req.params;
    const quantity = parseInt(req.body.quantity, 10);
    const size = req.body.size;

    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ message: "Quantity must be at least 1." });
    }
    const cart = await Cart.findOne({ userId });
    if (!cart) return res.status(404).json({ message: "Cart not found." });

    const line = cart.products.find((p) => sameLine(p, productId, size));
    if (!line) {
      return res.status(404).json({ message: "Product not found in cart." });
    }
    const product = await Product.findById(productId);
    if (!product) return res.status(404).json({ message: "Product not found." });

    const otherLines = cart.products
      .filter((p) => p !== line && p.productId.toString() === productId)
      .reduce((n, p) => n + p.quantity, 0);
    if (otherLines + quantity > product.stock) {
      return res
        .status(400)
        .json({ message: `Only ${product.stock} in stock.` });
    }

    line.quantity = quantity;
    const updatedCart = await save(cart);
    res.status(200).json({
      message: "Cart updated successfully.",
      cart: await cartResponse(updatedCart, userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not update the cart." });
  }
});

// Remove one cart line. Optional ?size= to target a single size.
router.delete("/remove/:userId/:productId", requireSelf, async (req, res) => {
  try {
    const { userId, productId } = req.params;
    const size = req.query.size;
    const cart = await Cart.findOne({ userId });
    if (!cart) return res.status(404).json({ message: "Cart not found." });

    const index = cart.products.findIndex((p) => sameLine(p, productId, size));
    if (index === -1) {
      return res.status(404).json({ message: "Product not found in cart." });
    }
    cart.products.splice(index, 1);
    const updatedCart = await save(cart);
    res.status(200).json({
      message: "Product removed from cart.",
      cart: await cartResponse(updatedCart, userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not remove the item." });
  }
});

// Empty the cart
router.delete("/clear/:userId", requireSelf, async (req, res) => {
  try {
    const { userId } = req.params;
    await Cart.updateOne({ userId }, { products: [], total_amount: 0 });
    res.status(200).json({
      message: "Cart cleared.",
      cart: await cartResponse(null, userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not clear the cart." });
  }
});

export default router;
