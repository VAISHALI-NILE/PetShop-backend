import express from "express";
import Order from "../models/order.js";
import Product from "../models/products.js";
import Cart from "../models/cart.js";
import { authenticate, requireSelf } from "../middleware/auth.js";
import { isId, PAYMENT_METHODS } from "../lib/validate.js";
import { summarize, unitPrice } from "../lib/pricing.js";

const router = express.Router();
router.use(authenticate);

// Adds product names/images for display without changing `products`.
async function withItems(orders) {
  const ids = [...new Set(orders.flatMap((o) => o.products.map((p) => String(p.productId))))];
  const products = await Product.find({ _id: { $in: ids } }, "name image").lean();
  const byId = new Map(products.map((p) => [p._id.toString(), p]));
  return orders.map((o) => {
    const obj = o.toObject ? o.toObject() : o;
    return {
      ...obj,
      items: obj.products.map((line) => {
        const p = byId.get(String(line.productId));
        return {
          productId: line.productId,
          quantity: line.quantity,
          size: line.size || "",
          price: line.price,
          name: p ? p.name : "Product no longer available",
          image: p ? p.image : null,
        };
      }),
    };
  });
}

async function restock(lines) {
  await Promise.all(
    lines.map((l) =>
      Product.updateOne({ _id: l.productId }, { $inc: { stock: l.quantity } })
    )
  );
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

  const reserved = [];
  try {
    const lines = [];
    for (const raw of products) {
      const quantity = parseInt(raw.quantity, 10);
      if (!isId(raw.productId) || !Number.isInteger(quantity) || quantity < 1) {
        throw Object.assign(new Error("Invalid item in order."), { status: 400 });
      }
      const product = await Product.findById(raw.productId).lean();
      if (!product) {
        throw Object.assign(new Error("A product in your order no longer exists."), {
          status: 404,
        });
      }
      const sizes = product.sizes || [];
      const size = raw.size ? String(raw.size) : "";
      if (sizes.length && !sizes.includes(size)) {
        throw Object.assign(new Error(`Please choose a size for ${product.name}.`), {
          status: 400,
        });
      }
      // Reserve stock atomically so two orders can't oversell.
      const updated = await Product.updateOne(
        { _id: product._id, stock: { $gte: quantity } },
        { $inc: { stock: -quantity } }
      );
      if (updated.modifiedCount !== 1) {
        throw Object.assign(
          new Error(`Sorry, only ${product.stock} of ${product.name} left in stock.`),
          { status: 409 }
        );
      }
      reserved.push({ productId: product._id, quantity });
      lines.push({ product, quantity, size });
    }

    const summary = summarize(lines);
    const order = await new Order({
      userId,
      products: lines.map(({ product, quantity, size }) => ({
        productId: product._id,
        quantity,
        size,
        price: unitPrice(product),
      })),
      totalAmount: summary.total,
      deliveryCharge: summary.delivery,
      discountAmount: summary.discount,
      address,
      paymentMethod,
      status: "Pending",
    }).save();

    if (fromCart) {
      await Cart.updateOne({ userId }, { products: [], total_amount: 0 });
    }

    const [withDetails] = await withItems([order]);
    res.status(201).json({ message: "Order created successfully", order: withDetails });
  } catch (error) {
    await restock(reserved).catch(() => {});
    res
      .status(error.status || 500)
      .json({ message: error.status ? error.message : "Could not place the order." });
  }
});

// All orders of the logged-in user (newest first). Empty list is a 200.
router.get("/orders/:userId", requireSelf, async (req, res) => {
  try {
    const orders = await Order.find({ userId: req.params.userId }).sort({ createdAt: -1 });
    res.status(200).json({ orders: await withItems(orders) });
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
    const order = await Order.findById(req.params.id);
    if (!order || String(order.userId) !== String(req.user.userId)) {
      return res.status(404).json({ message: "Order not found" });
    }
    const [withDetails] = await withItems([order]);
    res.status(200).json({ order: withDetails });
  } catch (error) {
    res.status(500).json({ message: "Could not load the order." });
  }
});

// Update order status. Customers may only cancel their own pending orders;
// other status changes (Shipped / Delivered) need an admin tool that does not
// exist yet.
router.put("/:id", async (req, res) => {
  const { status } = req.body;
  if (status !== "Cancelled") {
    return res
      .status(403)
      .json({ message: "Only cancelling an order is allowed from the shop." });
  }
  if (!isId(req.params.id)) {
    return res.status(400).json({ message: "Invalid order id." });
  }
  try {
    const order = await Order.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId, status: "Pending" },
      { status: "Cancelled" },
      { new: true }
    );
    if (!order) {
      return res
        .status(409)
        .json({ message: "Only pending orders can be cancelled." });
    }
    await restock(order.products);
    const [withDetails] = await withItems([order]);
    res.status(200).json({
      message: "Order cancelled.",
      order: withDetails,
    });
  } catch (error) {
    res.status(500).json({ message: "Could not update the order." });
  }
});

export default router;
