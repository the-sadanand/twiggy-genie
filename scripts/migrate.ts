import "dotenv/config";
import postgres from "postgres";
const sql=postgres(process.env.DATABASE_URL??"postgres://postgres:postgres@localhost:5432/twiggy_genie");
await sql.unsafe(`
CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE users ADD COLUMN IF NOT EXISTS email text;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_hash text;
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users(email);
CREATE TABLE IF NOT EXISTS profiles (user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, diet text NOT NULL, allergens jsonb NOT NULL, city text NOT NULL, budget integer NOT NULL CHECK (budget >= 0), address text NOT NULL DEFAULT '', lat double precision, lng double precision);
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS address text NOT NULL DEFAULT '';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lat double precision;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lng double precision;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'profiles_location_pair_check') THEN
    ALTER TABLE profiles ADD CONSTRAINT profiles_location_pair_check CHECK ((lat IS NULL) = (lng IS NULL));
  END IF;
END $$;
CREATE TABLE IF NOT EXISTS api_tokens (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE, token_hash text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL, revoked boolean NOT NULL DEFAULT false);
CREATE INDEX IF NOT EXISTS api_tokens_user_idx ON api_tokens(user_id);
CREATE TABLE IF NOT EXISTS restaurants (id text PRIMARY KEY, name text NOT NULL, city text NOT NULL, cuisine text NOT NULL, description text NOT NULL, lat double precision NOT NULL, lng double precision NOT NULL, rating double precision NOT NULL, open_hours text NOT NULL, is_open boolean NOT NULL, price_band integer NOT NULL, accepting_orders boolean NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS restaurants_city_open_idx ON restaurants(city,is_open,accepting_orders);
CREATE TABLE IF NOT EXISTS dishes (id text PRIMARY KEY, restaurant_id text NOT NULL REFERENCES restaurants(id), name text NOT NULL, veg_type text NOT NULL CHECK (veg_type IN ('veg','egg','nonveg')), jain_friendly boolean NOT NULL, spice_level integer NOT NULL, allergens jsonb NOT NULL, allergen_data_complete boolean NOT NULL DEFAULT true, price integer NOT NULL CHECK (price >= 0), prep_minutes integer NOT NULL, rating double precision NOT NULL, available boolean NOT NULL DEFAULT true);
CREATE INDEX IF NOT EXISTS dishes_restaurant_idx ON dishes(restaurant_id);
CREATE TABLE IF NOT EXISTS carts (id text PRIMARY KEY, user_id text NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE, restaurant_id text NOT NULL REFERENCES restaurants(id), version integer NOT NULL DEFAULT 1, updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS cart_items (id text PRIMARY KEY, cart_id text NOT NULL REFERENCES carts(id) ON DELETE CASCADE, dish_id text NOT NULL REFERENCES dishes(id), quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 20), UNIQUE(cart_id,dish_id));
CREATE TABLE IF NOT EXISTS orders (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), status text NOT NULL, total integer NOT NULL, address text NOT NULL, eta_minutes integer, created_at timestamptz NOT NULL DEFAULT now());
ALTER TABLE orders ALTER COLUMN eta_minutes DROP NOT NULL;
ALTER TABLE orders ALTER COLUMN eta_minutes DROP DEFAULT;
CREATE INDEX IF NOT EXISTS orders_user_idx ON orders(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS order_events (id bigserial PRIMARY KEY, order_id text NOT NULL REFERENCES orders(id), status text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS confirmations (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id), cart_id text NOT NULL REFERENCES carts(id), cart_version integer NOT NULL, snapshot jsonb NOT NULL, token_hash text NOT NULL, expires_at timestamptz NOT NULL, presented_at timestamptz, used boolean NOT NULL DEFAULT false);
ALTER TABLE confirmations ADD COLUMN IF NOT EXISTS presented_at timestamptz;
CREATE INDEX IF NOT EXISTS confirmations_user_idx ON confirmations(user_id,expires_at);
`);
console.log("Twiggy Genie database schema is ready.");
await sql.end();
