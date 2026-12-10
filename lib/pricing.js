// Shared price rules so the cart, orders and the frontend all agree.
export const DELIVERY_CHARGE = 50;

const round2 = (n) => Math.round(n * 100) / 100;

// Price after the product's own % discount.
export const unitPrice = (product) =>
  round2(product.price * (1 - (product.discount || 0) / 100));

// lines: [{ product, quantity }]
export const summarize = (lines) => {
  let subtotal = 0;
  let discount = 0;
  let itemCount = 0;
  for (const { product, quantity } of lines) {
    subtotal += product.price * quantity;
    discount += (product.price - unitPrice(product)) * quantity;
    itemCount += quantity;
  }
  subtotal = round2(subtotal);
  discount = round2(discount);
  const delivery = itemCount > 0 ? DELIVERY_CHARGE : 0;
  return {
    itemCount,
    subtotal,
    discount,
    delivery,
    total: round2(subtotal - discount + delivery),
  };
};
