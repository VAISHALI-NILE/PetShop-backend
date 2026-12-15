# Little Paws Pet Shop: Backend API

Express + PostgreSQL API for the [Pet Shop frontend](https://github.com/VAISHALI-NILE/PetShop).
Deployed on Render at `https://petshop-backend-4fxk.onrender.com`.

## Configuration

All secrets come from environment variables (nothing sensitive is committed).

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string, e.g. from [Neon](https://neon.tech) (free) |
| `JWT_SECRET` | yes | Long random string used to sign login tokens |
| `JWT_EXPIRES_IN` | no | Token lifetime, default `1d` |
| `SEED_ON_EMPTY` | no | Default `true`: fill an empty catalogue with the original 20 products on start-up |
| `PORT` | no | Default `5000` (Render sets this automatically) |

The server refuses to start if a required variable is missing. On Render, add the
variables under **Environment** before deploying.

On start-up the server creates its tables if they don't exist (`lib/schema.js`) and,
if the products table is empty, inserts the original catalogue (`seed-data.js`).
No manual migration or seeding step is needed.

## Free database setup (Neon)

1. Sign up at [neon.tech](https://neon.tech) (free plan, no card needed) and create a project.
2. On the project dashboard click **Connect** and copy the connection string. It looks like
   `postgresql://USER:PASSWORD@ep-xxxx.REGION.aws.neon.tech/neondb?sslmode=require`.
3. On Render, open this service → **Environment**, set `DATABASE_URL` to that string and
   `JWT_SECRET` to a long random string, remove the old `MONGODB_URI`, and save. Render redeploys.
4. Open `https://petshop-backend-4fxk.onrender.com/`; it should say `"database":"connected"`.

Neon's free databases sleep when idle and wake on the next request (about a second),
so no data is lost and nothing needs restarting. Any other Postgres host works too.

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

For a local database you can use Docker:

```bash
docker run -d --name petshop-pg -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:16
```

with `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres`.

## Tests

Needs a Postgres server the tests can create a database on (default
`postgres://postgres@127.0.0.1:5432/postgres`; override with `TEST_DATABASE_URL`):

```bash
TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:5432/postgres npm test
```

Creates a throwaway database, starts the real server against it (which seeds the catalogue),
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
