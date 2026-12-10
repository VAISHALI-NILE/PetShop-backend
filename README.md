# Little Paws Pet Shop: Backend API

Express + MongoDB (Mongoose) API for the [Pet Shop frontend](https://github.com/VAISHALI-NILE/PetShop).
Deployed on Render at `https://petshop-backend-4fxk.onrender.com`.

## Configuration

All secrets come from environment variables (nothing sensitive is committed).

| Variable | Required | Description |
| --- | --- | --- |
| `MONGODB_URI` | yes | MongoDB connection string (e.g. MongoDB Atlas) |
| `JWT_SECRET` | yes | Long random string used to sign login tokens |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `1d` |
| `PORT` | no | Default `5000` (Render sets this automatically) |

The server refuses to start if a required variable is missing. On Render, add the
variables under **Environment** before deploying.

## Running locally

```bash
npm install
```

```bash
cp .env.example .env
```

Edit `.env`, then:

```bash
npm run dev
```

To fill an empty database with the original 20-product catalogue:

```bash
node --env-file=.env seed.js
```

## Tests

```bash
npm test
```

Starts the real server against a throwaway in-memory MongoDB, seeds the catalogue
and exercises products, auth, profile, cart, orders and newsletter (including
ownership checks, stock limits and server-side totals).

## API

`🔒` = requires `Authorization: Bearer <token>` from `/user/login`; the user id in the
route or body must be the logged-in user's own.

| Method | Path | Description |
| --- | --- | --- |
| GET | `/` | Health check: `{ status, database }` |
| GET | `/product/get` | All products |
| GET | `/product/:productId` | One product (400 bad id, 404 missing) |
| POST | `/user/sign-up` | `{ name, email, password (≥6), phone? (10 digits), address? }` |
| POST | `/user/login` | `{ email, password }` → `{ token, userId, name }` |
| GET 🔒 | `/user/:userId` | Profile (never includes the password hash) |
| PUT 🔒 | `/user/:userId` | Update `{ name?, phone?, address? }` |
| PUT 🔒 | `/user/:userId/password` | `{ currentPassword, newPassword }` |
| GET 🔒 | `/cart/:userId` | Cart with product details and `summary` totals (empty cart → 200) |
| POST 🔒 | `/cart/add` | `{ userId, productId, quantity, size? }` (size required if the product has sizes) |
| PUT 🔒 | `/cart/update/:userId/:productId` | `{ quantity, size? }` |
| DELETE 🔒 | `/cart/remove/:userId/:productId?size=` | Remove a line |
| DELETE 🔒 | `/cart/clear/:userId` | Empty the cart |
| POST 🔒 | `/order/create` | `{ userId, products:[{productId, quantity, size}], address, paymentMethod: cash\|upi\|card, fromCart? }`. Totals are computed on the server; stock is reserved atomically. |
| GET 🔒 | `/order/orders/:userId` | Order history, newest first (`[]` when none) |
| GET 🔒 | `/order/:id` | One of your orders |
| PUT 🔒 | `/order/:id` | `{ status: "Cancelled" }`: cancel your own *pending* order (stock restored) |
| POST | `/newsletter/subscribe` | `{ email }` |

Pricing rules (`lib/pricing.js`): unit price = price minus the product's % discount;
flat ₹50 delivery when the cart is not empty. **No payment is processed**:
`paymentMethod` records how the customer will pay on delivery.

When the database is unreachable, every data route answers `503` straight away
instead of hanging.
