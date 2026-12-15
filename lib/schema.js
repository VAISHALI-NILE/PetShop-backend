// Database schema. Applied automatically at startup (idempotent), so a new,
// empty Postgres database (e.g. a free Neon project) needs no manual setup.
export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id          char(24) PRIMARY KEY,
  name        text NOT NULL,
  email       text NOT NULL UNIQUE,
  password    text NOT NULL,
  address     text,
  phone       text CHECK (phone IS NULL OR phone ~ '^[0-9]{10}$'),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS products (
  id          char(24) PRIMARY KEY,
  name        text NOT NULL,
  description text,
  price       numeric(10,2) NOT NULL CHECK (price >= 0),
  image       text,
  stock       integer NOT NULL CHECK (stock >= 0),
  category    text NOT NULL DEFAULT 'Miscellaneous'
              CHECK (category IN ('Clothing','Electronics','Toys','Accessories','Miscellaneous')),
  sizes       text[] NOT NULL DEFAULT '{}',
  discount    numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount >= 0 AND discount <= 100),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS cart_items (
  user_id     char(24) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id  char(24) NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  size        text NOT NULL DEFAULT '',
  quantity    integer NOT NULL CHECK (quantity >= 1),
  added_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, product_id, size)
);

CREATE TABLE IF NOT EXISTS orders (
  id               char(24) PRIMARY KEY,
  user_id          char(24) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  total_amount     numeric(10,2) NOT NULL CHECK (total_amount >= 0),
  delivery_charge  numeric(10,2) NOT NULL DEFAULT 0,
  discount_amount  numeric(10,2) NOT NULL DEFAULT 0,
  address          text NOT NULL,
  status           text NOT NULL DEFAULT 'Pending'
                   CHECK (status IN ('Pending','Shipped','Delivered','Cancelled')),
  payment_method   text NOT NULL DEFAULT 'cash' CHECK (payment_method IN ('cash','upi','card')),
  date_of_delivery timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders (user_id, created_at DESC);

-- Order lines keep a snapshot of the product name and image so order
-- history still reads correctly if a product is later removed.
CREATE TABLE IF NOT EXISTS order_items (
  order_id    char(24) NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  line        integer NOT NULL,
  product_id  char(24) REFERENCES products(id) ON DELETE SET NULL,
  name        text NOT NULL,
  image       text,
  quantity    integer NOT NULL CHECK (quantity >= 1),
  size        text NOT NULL DEFAULT '',
  price       numeric(10,2) NOT NULL,
  PRIMARY KEY (order_id, line)
);

CREATE TABLE IF NOT EXISTS subscribers (
  email       text PRIMARY KEY,
  created_at  timestamptz NOT NULL DEFAULT now()
);
`;
