// End-to-end API tests: starts the real server against a throwaway
// Postgres database (created and dropped per run), seeds the original catalogue and exercises each route.
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import pg from "pg";

// A Postgres server the tests may create databases on.
const ADMIN_URL =
  process.env.TEST_DATABASE_URL || "postgres://postgres@127.0.0.1:5432/postgres";
const DB_NAME = `petshop_test_${process.pid}`;
const dbUrl = () => {
  const u = new URL(ADMIN_URL);
  u.pathname = "/" + DB_NAME;
  return u.toString();
};

const PORT = 5099;
const BASE = `http://127.0.0.1:${PORT}`;
let server;

const api = async (method, path, body, token) => {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: await res.json() };
};

const admin = async (sql) => {
  const c = new pg.Client({ connectionString: ADMIN_URL });
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
};

before(async () => {
  await admin(`DROP DATABASE IF EXISTS ${DB_NAME}`);
  await admin(`CREATE DATABASE ${DB_NAME}`);

  // The server creates the tables and seeds the catalogue on start-up.
  server = spawn(process.execPath, ["index.js"], {
    env: { ...process.env, PORT: String(PORT), DATABASE_URL: dbUrl(), JWT_SECRET: "test-secret" },
    stdio: "pipe",
  });
  for (let i = 0; i < 75; i++) {
    try {
      const r = await fetch(BASE + "/");
      const j = await r.json();
      if (j.database === "connected") return;
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error("server did not start");
});

after(async () => {
  if (server) {
    const exited = new Promise((r) => server.once("exit", r));
    server.kill();
    await exited;
  }
  await admin(`DROP DATABASE IF EXISTS ${DB_NAME}`);
});

const state = {};

test("products list and detail", async () => {
  const list = await api("GET", "/product/get");
  assert.equal(list.status, 200);
  assert.equal(list.body.length, 20);
  state.collar = list.body.find((p) => p.name === "Dog Collar");
  state.kit = list.body.find((p) => p.name === "Pet Grooming Kit"); // no sizes

  const one = await api("GET", `/product/${state.collar._id}`);
  assert.equal(one.status, 200);
  assert.equal(one.body.name, "Dog Collar");
  assert.equal((await api("GET", "/product/not-an-id")).status, 400);
  assert.equal((await api("GET", "/product/64b7f0000000000000000000")).status, 404);
});

test("sign-up validation, login and profile", async () => {
  assert.equal((await api("POST", "/user/sign-up", { name: "A", email: "bad", password: "123456" })).status, 400);
  assert.equal((await api("POST", "/user/sign-up", { name: "A", email: "a@b.co", password: "123" })).status, 400);
  const ok = await api("POST", "/user/sign-up", {
    name: "Test User", email: "Test@Example.com", password: "secret1", phone: "9876543210", address: "1 Paw St",
  });
  assert.equal(ok.status, 201);
  assert.equal((await api("POST", "/user/sign-up", { name: "x", email: "test@example.com", password: "secret1" })).status, 409);

  assert.equal((await api("POST", "/user/login", { email: "test@example.com", password: "nope" })).status, 401);
  const login = await api("POST", "/user/login", { email: "test@example.com", password: "secret1" });
  assert.equal(login.status, 200);
  state.token = login.body.token;
  state.userId = login.body.userId;

  const me = await api("GET", `/user/${state.userId}`, null, state.token);
  assert.equal(me.status, 200);
  assert.equal(me.body.password, undefined, "password hash must not be returned");
  assert.equal((await api("GET", `/user/${state.userId}`)).status, 401);

  // another user cannot read this profile
  await api("POST", "/user/sign-up", { name: "Other", email: "o@example.com", password: "secret2" });
  const other = await api("POST", "/user/login", { email: "o@example.com", password: "secret2" });
  state.otherToken = other.body.token;
  assert.equal((await api("GET", `/user/${state.userId}`, null, state.otherToken)).status, 403);

  const upd = await api("PUT", `/user/${state.userId}`, { address: "2 Paw St", phone: "123" }, state.token);
  assert.equal(upd.status, 400);
  const upd2 = await api("PUT", `/user/${state.userId}`, { address: "2 Paw St" }, state.token);
  assert.equal(upd2.body.user.address, "2 Paw St");

  assert.equal((await api("PUT", `/user/${state.userId}/password`, { currentPassword: "wrong", newPassword: "secret9" }, state.token)).status, 400);
  assert.equal((await api("PUT", `/user/${state.userId}/password`, { currentPassword: "secret1", newPassword: "secret9" }, state.token)).status, 200);
  assert.equal((await api("POST", "/user/login", { email: "test@example.com", password: "secret9" })).status, 200);
});

test("cart add / update / remove with server totals", async () => {
  const { userId, token, collar, kit } = state;
  const empty = await api("GET", `/cart/${userId}`, null, token);
  assert.equal(empty.status, 200);
  assert.equal(empty.body.cart.items.length, 0);

  assert.equal((await api("POST", "/cart/add", { userId, productId: collar._id, quantity: 1 }, token)).status, 400, "size required");
  assert.equal((await api("POST", "/cart/add", { userId, productId: collar._id, quantity: 1, size: "m" }, state.otherToken)).status, 403);

  let r = await api("POST", "/cart/add", { userId, productId: collar._id, quantity: 2, size: "m" }, token);
  assert.equal(r.status, 201);
  r = await api("POST", "/cart/add", { userId, productId: kit._id, quantity: 1 }, token);
  assert.equal(r.status, 201);
  // 2 x 1200 + 1 x 200 = 2600, 10% off = 260, + 50 delivery
  assert.deepEqual(r.body.cart.summary, { itemCount: 3, subtotal: 2600, discount: 260, delivery: 50, total: 2390 });

  assert.equal((await api("POST", "/cart/add", { userId, productId: collar._id, quantity: 39, size: "s" }, token)).status, 400, "stock limit");

  r = await api("PUT", `/cart/update/${userId}/${collar._id}`, { quantity: 3, size: "m" }, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.cart.summary.itemCount, 4);

  r = await api("DELETE", `/cart/remove/${userId}/${kit._id}`, null, token);
  assert.equal(r.status, 200);
  assert.equal(r.body.cart.items.length, 1);
  assert.equal(r.body.cart.summary.total, 3 * 1080 + 50);
});

test("order from cart: totals, stock, cart cleared, history, cancel", async () => {
  const { userId, token, collar } = state;
  const bad = await api("POST", "/order/create", { userId, products: [{ productId: collar._id, quantity: 1, size: "m" }], paymentMethod: "cash" }, token);
  assert.equal(bad.status, 400, "address required");

  const r = await api("POST", "/order/create", {
    userId,
    products: [{ productId: collar._id, quantity: 3, size: "m" }],
    address: "2 Paw St, Pune, MH 411001",
    paymentMethod: "upi",
    totalAmount: 1, // ignored: server computes
    fromCart: true,
  }, token);
  assert.equal(r.status, 201);
  assert.equal(r.body.order.totalAmount, 3290);
  assert.equal(r.body.order.items[0].name, "Dog Collar");

  const prod = await api("GET", `/product/${collar._id}`);
  assert.equal(prod.body.stock, 37);
  const cart = await api("GET", `/cart/${userId}`, null, token);
  assert.equal(cart.body.cart.items.length, 0);

  const hist = await api("GET", `/order/orders/${userId}`, null, token);
  assert.equal(hist.body.orders.length, 1);
  const otherHist = await api("GET", `/order/orders/${userId}`, null, state.otherToken);
  assert.equal(otherHist.status, 403);

  const id = r.body.order._id;
  assert.equal((await api("PUT", `/order/${id}`, { status: "Delivered" }, token)).status, 403);
  assert.equal((await api("PUT", `/order/${id}`, { status: "Cancelled" }, state.otherToken)).status, 409);
  const c = await api("PUT", `/order/${id}`, { status: "Cancelled" }, token);
  assert.equal(c.status, 200);
  assert.equal((await api("GET", `/product/${collar._id}`)).body.stock, 40, "stock restored");

  const tooMany = await api("POST", "/order/create", {
    userId, products: [{ productId: collar._id, quantity: 41, size: "m" }], address: "x", paymentMethod: "cash",
  }, token);
  assert.equal(tooMany.status, 409);
});

test("newsletter", async () => {
  assert.equal((await api("POST", "/newsletter/subscribe", { email: "nope" })).status, 400);
  assert.equal((await api("POST", "/newsletter/subscribe", { email: "a@b.co" })).status, 201);
  assert.equal((await api("POST", "/newsletter/subscribe", { email: "A@b.co" })).status, 200);
});
