import express from "express";
import { query } from "../lib/db.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { isId } from "../lib/validate.js";
import { summarize, unitPrice, DELIVERY_CHARGE } from "../lib/pricing.js";

const router = express.Router();

// Every cart route acts on the logged-in user's own cart.
router.use(authenticate);

// Cart lines + product details + server-computed totals.
async function cartResponse(userId) {
  const { rows } = await query(
    `SELECT c.product_id, c.quantity, c.size, p.*
       FROM cart_items c JOIN products p ON p.id = c.product_id
      WHERE c.user_id = $1
      ORDER BY c.added_at, c.product_id, c.size`,
    [userId]
  );
  const items = rows.map((r) => ({
    productId: r.product_id,
    quantity: r.quantity,
    size: r.size,
    name: r.name,
    image: r.image,
    category: r.category,
    price: r.price,
    discount: r.discount || 0,
    unitPrice: unitPrice(r),
    stock: r.stock,
  }));
  const summary = summarize(rows.map((r) => ({ product: r, quantity: r.quantity })));
  return {
    userId,
    products: items.map(({ productId, quantity, size }) => ({ productId, quantity, size })),
    items,
    total_amount: summary.subtotal,
    delivery_charges: DELIVERY_CHARGE,
    summary,
  };
}

// Finds one cart line. With no size given, matches the product's first line.
async function findLine(userId, productId, size) {
  const { rows } =
    size === undefined
      ? await query(
          `SELECT * FROM cart_items WHERE user_id=$1 AND product_id=$2 ORDER BY added_at LIMIT 1`,
          [userId, productId]
        )
      : await query(
          `SELECT * FROM cart_items WHERE user_id=$1 AND product_id=$2 AND size=$3`,
          [userId, productId, String(size)]
        );
  return rows[0];
}

const getProduct = async (id) =>
  isId(id) ? (await query("SELECT * FROM products WHERE id = $1", [id])).rows[0] : undefined;

// Get the user's cart (an empty cart is a normal 200 response)
router.get("/:userId", requireSelf, async (req, res) => {
  try {
    res.status(200).json({ cart: await cartResponse(req.params.userId) });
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
    const product = await getProduct(productId);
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

    const { rows } = await query(
      `SELECT COALESCE(sum(quantity), 0)::int AS n FROM cart_items WHERE user_id=$1 AND product_id=$2`,
      [userId, productId]
    );
    const inCart = rows[0].n;
    if (inCart + quantity > product.stock) {
      const left = Math.max(product.stock - inCart, 0);
      return res.status(400).json({
        message:
          left > 0
            ? `Only ${left} more can be added (stock limit).`
            : "You already have all available stock of this item in your cart.",
      });
    }

    await query(
      `INSERT INTO cart_items (user_id, product_id, size, quantity) VALUES ($1,$2,$3,$4)
       ON CONFLICT (user_id, product_id, size)
       DO UPDATE SET quantity = cart_items.quantity + EXCLUDED.quantity`,
      [userId, productId, size, quantity]
    );
    res.status(201).json({
      message: "Product added to cart successfully.",
      cart: await cartResponse(userId),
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

    if (!Number.isInteger(quantity) || quantity < 1) {
      return res.status(400).json({ message: "Quantity must be at least 1." });
    }
    if (!isId(productId)) {
      return res.status(404).json({ message: "Product not found in cart." });
    }
    const line = await findLine(userId, productId, req.body.size);
    if (!line) {
      return res.status(404).json({ message: "Product not found in cart." });
    }
    const product = await getProduct(productId);
    if (!product) return res.status(404).json({ message: "Product not found." });

    const { rows } = await query(
      `SELECT COALESCE(sum(quantity), 0)::int AS n FROM cart_items
        WHERE user_id=$1 AND product_id=$2 AND size <> $3`,
      [userId, productId, line.size]
    );
    if (rows[0].n + quantity > product.stock) {
      return res.status(400).json({ message: `Only ${product.stock} in stock.` });
    }

    await query(
      `UPDATE cart_items SET quantity=$4 WHERE user_id=$1 AND product_id=$2 AND size=$3`,
      [userId, productId, line.size, quantity]
    );
    res.status(200).json({
      message: "Cart updated successfully.",
      cart: await cartResponse(userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not update the cart." });
  }
});

// Remove one cart line. Optional ?size= to target a single size.
router.delete("/remove/:userId/:productId", requireSelf, async (req, res) => {
  try {
    const { userId, productId } = req.params;
    const line = isId(productId) ? await findLine(userId, productId, req.query.size) : null;
    if (!line) {
      return res.status(404).json({ message: "Product not found in cart." });
    }
    await query(`DELETE FROM cart_items WHERE user_id=$1 AND product_id=$2 AND size=$3`, [
      userId,
      productId,
      line.size,
    ]);
    res.status(200).json({
      message: "Product removed from cart.",
      cart: await cartResponse(userId),
    });
  } catch (error) {
    res.status(500).json({ message: "Could not remove the item." });
  }
});

// Empty the cart
router.delete("/clear/:userId", requireSelf, async (req, res) => {
  try {
    await query("DELETE FROM cart_items WHERE user_id = $1", [req.params.userId]);
    res.status(200).json({ message: "Cart cleared.", cart: await cartResponse(req.params.userId) });
  } catch (error) {
    res.status(500).json({ message: "Could not clear the cart." });
  }
});

export default router;
