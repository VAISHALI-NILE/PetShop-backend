import express from "express";
import { query, tx, newId } from "../lib/db.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { isId, PAYMENT_METHODS } from "../lib/validate.js";
import { summarize, unitPrice } from "../lib/pricing.js";

const router = express.Router();
router.use(authenticate);

const fail = (status, message) => Object.assign(new Error(message), { status });

// Builds the API shape of orders (same fields the frontend has always used).
async function toOrders(db, orderRows) {
  if (!orderRows.length) return [];
  const { rows: lines } = await db.query(
    `SELECT oi.*, p.name AS p_name, p.image AS p_image
       FROM order_items oi LEFT JOIN products p ON p.id = oi.product_id
      WHERE oi.order_id = ANY($1) ORDER BY oi.order_id, oi.line`,
    [orderRows.map((o) => o.id)]
  );
  const byOrder = new Map();
  for (const l of lines) {
    if (!byOrder.has(l.order_id)) byOrder.set(l.order_id, []);
    byOrder.get(l.order_id).push(l);
  }
  return orderRows.map((o) => {
    const ls = byOrder.get(o.id) || [];
    return {
      _id: o.id,
      userId: o.user_id,
      products: ls.map((l) => ({
        productId: l.product_id,
        quantity: l.quantity,
        size: l.size,
        price: l.price,
      })),
      items: ls.map((l) => ({
        productId: l.product_id,
        quantity: l.quantity,
        size: l.size,
        price: l.price,
        name: l.p_name || l.name || "Product no longer available",
        image: l.p_image || l.image || null,
      })),
      totalAmount: o.total_amount,
      deliveryCharge: o.delivery_charge,
      discountAmount: o.discount_amount,
      address: o.address,
      status: o.status,
      paymentMethod: o.payment_method,
      dateOfDelivery: o.date_of_delivery,
      createdAt: o.created_at,
      updatedAt: o.updated_at,
    };
  });
}

// Create a new order. Prices and totals are calculated here, never trusted
// from the browser. No payment is taken: paymentMethod records how the
// customer intends to pay on delivery.
router.post("/create", requireSelf, async (req, res) => {
  const { userId, products, paymentMethod, fromCart } = req.body;
  const address = req.body.address?.trim();

  if (!Array.isArray(products) || products.length === 0) {
    return res.status(400).json({ message: "Your order has no items." });
  }
  if (!address) {
    return res.status(400).json({ message: "A delivery address is required." });
  }
  if (!PAYMENT_METHODS.includes(paymentMethod)) {
    return res.status(400).json({ message: "Please choose a payment method." });
  }

  try {
    const order = await tx(async (db) => {
      const lines = [];
      for (const raw of products) {
        const quantity = parseInt(raw.quantity, 10);
        if (!isId(raw.productId) || !Number.isInteger(quantity) || quantity < 1) {
          throw fail(400, "Invalid item in order.");
        }
        const { rows } = await db.query("SELECT * FROM products WHERE id = $1", [raw.productId]);
        const product = rows[0];
        if (!product) throw fail(404, "A product in your order no longer exists.");

        const sizes = product.sizes || [];
        const size = raw.size ? String(raw.size) : "";
        if (sizes.length && !sizes.includes(size)) {
          throw fail(400, `Please choose a size for ${product.name}.`);
        }
        // Reserve stock atomically so two orders can't oversell. The whole
        // transaction rolls back (restoring stock) if anything later fails.
        const updated = await db.query(
          "UPDATE products SET stock = stock - $2, updated_at = now() WHERE id = $1 AND stock >= $2",
          [product.id, quantity]
        );
        if (updated.rowCount !== 1) {
          const left = (await db.query("SELECT stock FROM products WHERE id = $1", [product.id]))
            .rows[0].stock;
          throw fail(409, `Sorry, only ${left} of ${product.name} left in stock.`);
        }
        lines.push({ product, quantity, size });
      }

      const summary = summarize(lines);
      const id = newId();
      const { rows: orderRows } = await db.query(
        `INSERT INTO orders (id, user_id, total_amount, delivery_charge, discount_amount, address, status, payment_method)
         VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7) RETURNING *`,
        [id, userId, summary.total, summary.delivery, summary.discount, address, paymentMethod]
      );
      let line = 0;
      for (const { product, quantity, size } of lines) {
        await db.query(
          `INSERT INTO order_items (order_id, line, product_id, name, image, quantity, size, price)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [id, line++, product.id, product.name, product.image, quantity, size, unitPrice(product)]
        );
      }
      if (fromCart) {
        await db.query("DELETE FROM cart_items WHERE user_id = $1", [userId]);
      }
      const [result] = await toOrders(db, orderRows);
      return result;
    });
    res.status(201).json({ message: "Order created successfully", order });
  } catch (error) {
    res
      .status(error.status || 500)
      .json({ message: error.status ? error.message : "Could not place the order." });
  }
});

// All orders of the logged-in user (newest first). Empty list is a 200.
router.get("/orders/:userId", requireSelf, async (req, res) => {
  try {
    const { rows } = await query(
      "SELECT * FROM orders WHERE user_id = $1 ORDER BY created_at DESC, id DESC",
      [req.params.userId]
    );
    res.status(200).json({ orders: await toOrders({ query }, rows) });
  } catch (error) {
    res.status(500).json({ message: "Could not load your orders." });
  }
});

// One order (owner only)
router.get("/:id", async (req, res) => {
  if (!isId(req.params.id)) {
    return res.status(400).json({ message: "Invalid order id." });
  }
  try {
    const { rows } = await query("SELECT * FROM orders WHERE id = $1 AND user_id = $2", [
      req.params.id,
      req.user.userId,
    ]);
    if (!rows.length) return res.status(404).json({ message: "Order not found" });
    const [order] = await toOrders({ query }, rows);
    res.status(200).json({ order });
  } catch (error) {
    res.status(500).json({ message: "Could not load the order." });
  }
});

// Update order status. Customers may only cancel their own pending orders;
// other status changes (Shipped / Delivered) need an admin tool that does not
// exist yet.
router.put("/:id", async (req, res) => {
  if (req.body.status !== "Cancelled") {
    return res
      .status(403)
      .json({ message: "Only cancelling an order is allowed from the shop." });
  }
  if (!isId(req.params.id)) {
    return res.status(400).json({ message: "Invalid order id." });
  }
  try {
    const order = await tx(async (db) => {
      const { rows } = await db.query(
        `UPDATE orders SET status = 'Cancelled', updated_at = now()
          WHERE id = $1 AND user_id = $2 AND status = 'Pending' RETURNING *`,
        [req.params.id, req.user.userId]
      );
      if (!rows.length) return null;
      // Put the reserved stock back.
      await db.query(
        `UPDATE products p SET stock = p.stock + oi.quantity, updated_at = now()
           FROM order_items oi WHERE oi.order_id = $1 AND oi.product_id = p.id`,
        [req.params.id]
      );
      const [result] = await toOrders(db, rows);
      return result;
    });
    if (!order) {
      return res.status(409).json({ message: "Only pending orders can be cancelled." });
    }
    res.status(200).json({ message: "Order cancelled.", order });
  } catch (error) {
    res.status(500).json({ message: "Could not update the order." });
  }
});

export default router;
