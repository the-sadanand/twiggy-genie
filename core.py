"""Business rules. REST, MCP and Genie all go through here, so guardrails cannot be skipped."""
import hashlib, hmac, json, math, os, re, secrets, sqlite3, threading, time
from functools import wraps
from pathlib import Path

HIGH_VALUE, CONFIRM_TTL, STEP = 2000, 300, int(os.getenv("STAGE_SECONDS", "30"))
STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"]
DB = sqlite3.connect(os.getenv("DB_PATH", "twiggy.db"), check_same_thread=False, isolation_level=None)
LOCK = threading.RLock()
DB.executescript("""
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY, email TEXT UNIQUE, pw TEXT, token TEXT UNIQUE, profile TEXT);
CREATE TABLE IF NOT EXISTS carts(uid INT, dish TEXT, qty INT, PRIMARY KEY(uid, dish));
CREATE TABLE IF NOT EXISTS confirms(id TEXT PRIMARY KEY, uid INT, snap TEXT, expires REAL, used INT DEFAULT 0);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, uid INT, snap TEXT, placed REAL, cancelled INT DEFAULT 0);
""")

def q(sql, *args): return DB.execute(sql, args)

def tx(fn):
    @wraps(fn)
    def run(*a, **k):
        with LOCK:
            if DB.in_transaction: return fn(*a, **k)
            q("BEGIN IMMEDIATE")
            try: result = fn(*a, **k)
            except BaseException:
                q("ROLLBACK"); raise
            q("COMMIT")
            return result
    return run

# ---- catalogue (read-only, in memory). Descriptions are never loaded: prompt-injection surface ----
def load():
    base = Path(os.getenv("DATA_DIR", "data"))
    def read(name, keys):
        return {row["id"]: {k: row[k] for k in keys.split()} for row in json.loads((base / name).read_text(encoding="utf-8"))}
    return (read("restaurants.json", "id name city cuisine lat lng rating is_open"),
            read("dishes.json", "id restaurant_id name veg_type jain_friendly spice_level allergens price prep_minutes rating"))

R, D = load()
ALLERGENS = {"dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"}
ALIASES = {"nut": ["peanut", "tree_nut"], "groundnut": ["peanut"], "milk": ["dairy"], "lactose": ["dairy"],
           "wheat": ["gluten"], "soya": ["soy"], "seafood": ["shellfish"], "prawn": ["shellfish"]}

def allergens(values):
    found = set()
    for v in values:
        k = re.sub(r"[\s-]+", "_", v.strip().lower()).rstrip("s")
        if k in ("", "none"): continue
        if k not in ALLERGENS | set(ALIASES): raise ValueError(f"Cannot screen for '{v}'. Known: {sorted(ALLERGENS)}")
        found.update(ALIASES.get(k, [k]))
    return sorted(found)

# ---- accounts ----
def digest(token): return hashlib.sha256(token.encode()).hexdigest()
def hashpw(pw, salt): return hashlib.scrypt(pw.encode(), salt=salt, n=2**14, r=8, p=1).hex()

def clean(profile):
    profile["city"] = profile["city"].strip().lower()
    profile["allergens"] = allergens(profile["allergens"])
    if profile["city"] not in {r["city"].lower() for r in R.values()}: raise ValueError("We do not deliver in that city")
    return json.dumps(profile)

def issue(uid):
    token = secrets.token_urlsafe(32)
    q("UPDATE users SET token=? WHERE id=?", digest(token), uid)
    return token

@tx
def register(profile, email=None, password=None):
    salt = secrets.token_bytes(16)
    pw = f"{salt.hex()}:{hashpw(password, salt)}" if password else None
    try: cur = q("INSERT INTO users(email,pw,profile) VALUES(?,?,?)", email and email.lower(), pw, clean(profile))
    except sqlite3.IntegrityError: raise ValueError("Email already registered")
    return issue(cur.lastrowid)

@tx
def login(email, password):
    row = q("SELECT id,pw FROM users WHERE email=?", email.lower()).fetchone()
    if row and row[1]:
        salt, expected = row[1].split(":")
        if hmac.compare_digest(hashpw(password, bytes.fromhex(salt)), expected): return issue(row[0])
    raise ValueError("Wrong email or password")

@tx
def user_for(header):
    kind, _, token = header.partition(" ")
    row = token and kind.lower() == "bearer" and q("SELECT id FROM users WHERE token=?", digest(token)).fetchone()
    return row[0] if row else None

@tx
def profile(uid): return json.loads(q("SELECT profile FROM users WHERE id=?", uid).fetchone()[0])

@tx
def set_profile(uid, p): q("UPDATE users SET profile=? WHERE id=?", clean(p), uid)

# ---- guardrails ----
def blocked(d, p):
    if hit := set(p["allergens"]) & set(d["allergens"]): return f"contains allergen: {', '.join(sorted(hit))}"
    diet, kind = p["diet"], d["veg_type"]
    veg = kind == "veg" and "egg" not in d["allergens"]
    if diet == "jain" and not (veg and d["jain_friendly"]): return "not Jain-friendly"
    if diet == "veg" and not veg: return "not vegetarian"
    if diet == "eggetarian" and kind == "nonveg": return "not eggetarian"

def in_city(r, p): return r["city"].lower() == p["city"]

def eta(d, p):
    r = R[d["restaurant_id"]]
    local = [x for x in R.values() if in_city(x, p)]
    lat = p.get("lat") or sum(x["lat"] for x in local) / len(local)
    lon = p.get("lng") or sum(x["lng"] for x in local) / len(local)
    a = (math.sin(math.radians(r["lat"] - lat) / 2) ** 2 + math.cos(math.radians(lat))
         * math.cos(math.radians(r["lat"])) * math.sin(math.radians(r["lng"] - lon) / 2) ** 2)
    return d["prep_minutes"] + round(12742 * math.asin(math.sqrt(a)) * 3)  # 20 km/h

def dish(dish_id, p):
    d = D.get(dish_id)
    if not d or not in_city(R[d["restaurant_id"]], p): raise ValueError("Dish not available in your city")
    if not R[d["restaurant_id"]]["is_open"]: raise ValueError("Restaurant is closed")
    if why := blocked(d, p): raise ValueError(f"Blocked for your safety: {why}")
    return d

def view(d, p): return {k: d[k] for k in ("id", "restaurant_id", "name", "price", "veg_type", "spice_level", "rating", "allergens")} | {"eta_min": eta(d, p)}

# ---- commerce ----
def search(uid, query="", cuisine="", veg_only=False, max_price=None, min_rating=0.0, max_eta=None, min_spice=0):
    p, found = profile(uid), {}
    for d in D.values():
        r = R[d["restaurant_id"]]
        if (not in_city(r, p) or not r["is_open"] or d["spice_level"] < min_spice or blocked(d, p) or r["rating"] < min_rating
                or cuisine.lower() not in r["cuisine"].lower()
                or query.lower() not in f"{d['name']} {r['name']}".lower()
                or (veg_only and d["veg_type"] != "veg") or (max_price is not None and d["price"] > max_price)
                or (max_eta is not None and eta(d, p) > max_eta)): continue
        found.setdefault(r["id"], {k: r[k] for k in ("id", "name", "cuisine", "rating")} | {"dishes": []})["dishes"].append(view(d, p))
    top = sorted(found.values(), key=lambda r: -r["rating"])[:6]
    return {"restaurants": [r | {"dishes": sorted(r["dishes"], key=lambda d: -d["rating"])[:4]} for r in top]}

def menu(uid, restaurant_id):
    p, r = profile(uid), R.get(restaurant_id)
    if not r or not in_city(r, p): raise ValueError("Restaurant not found in your city")
    return {"open": r["is_open"], "dishes": [view(d, p) for d in D.values() if d["restaurant_id"] == restaurant_id and not blocked(d, p)]}

@tx
def cart(uid):
    p, items, etas = profile(uid), [], []
    for did, qty in q("SELECT dish,qty FROM carts WHERE uid=? ORDER BY dish", uid).fetchall():
        d = dish(did, p)  # revalidated: the profile may have changed
        items.append({"dish_id": did, "name": d["name"], "qty": qty, "price": d["price"]})
        etas.append(eta(d, p))
    total = round(sum(i["qty"] * i["price"] for i in items), 2)
    return {"items": items, "total": total, "eta_min": max(etas, default=0),
            "needs_extra_confirmation": total > HIGH_VALUE, "over_budget": total > p["budget"]}

@tx
def add_to_cart(uid, dish_id, quantity=1):
    """Sets the quantity; 0 removes the dish."""
    if not 0 <= quantity <= 20: raise ValueError("Quantity must be 0 to 20")
    if quantity == 0: q("DELETE FROM carts WHERE uid=? AND dish=?", uid, dish_id)
    else:
        d = dish(dish_id, profile(uid))
        if any(D[x[0]]["restaurant_id"] != d["restaurant_id"] for x in q("SELECT dish FROM carts WHERE uid=?", uid)):
            raise ValueError("Cart has another restaurant's dishes; remove them first (quantity 0)")
        q("INSERT INTO carts VALUES(?,?,?) ON CONFLICT(uid,dish) DO UPDATE SET qty=excluded.qty", uid, dish_id, quantity)
    return cart(uid)

@tx
def preview(uid):
    c = cart(uid)
    if not c["items"]: raise ValueError("Cart is empty")
    cid = secrets.token_urlsafe(16)
    q("INSERT INTO confirms(id,uid,snap,expires) VALUES(?,?,?,?)", cid, uid, json.dumps(c), time.time() + CONFIRM_TTL)
    return c | {"confirmation_id": cid, "expires_in": CONFIRM_TTL}

@tx
def place(uid, confirmation_id, confirm_large_order=False):
    row = q("SELECT snap FROM confirms WHERE id=? AND uid=? AND used=0 AND expires>?", confirmation_id, uid, time.time()).fetchone()
    if not row: raise ValueError("Invalid or expired confirmation id; call preview_order")
    c = cart(uid)
    if c != json.loads(row[0]): raise ValueError("Cart changed; preview again")
    if c["needs_extra_confirmation"] and not confirm_large_order:
        raise ValueError("Above 2000: ask the user again, then set confirm_large_order")
    q("UPDATE confirms SET used=1 WHERE id=?", confirmation_id)
    oid = secrets.token_hex(8)
    q("INSERT INTO orders(id,uid,snap,placed) VALUES(?,?,?,?)", oid, uid, json.dumps(c), time.time())
    q("DELETE FROM carts WHERE uid=?", uid)
    return track(uid, oid)

@tx
def track(uid, order_id):
    row = q("SELECT snap,placed,cancelled FROM orders WHERE id=? AND uid=?", order_id, uid).fetchone()
    if not row: raise ValueError("Order not found")
    status = "CANCELLED" if row[2] else STAGES[min(int((time.time() - row[1]) // STEP), 4)]
    return {"order_id": order_id, "status": status, "total": json.loads(row[0])["total"]}

@tx
def cancel(uid, order_id):
    if track(uid, order_id)["status"] not in STAGES[:2]: raise ValueError("Too late to cancel")
    q("UPDATE orders SET cancelled=1 WHERE id=?", order_id)
    return track(uid, order_id)
