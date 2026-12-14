"""
ETRA — FROM QUERY TO PREDICTION
Synthetic data pipeline that backs every number shown in the ad.

Run:  python3 -I scripts/build_dataset.py
Out:  data/pipeline.json   (consumed by src/campaigns/sql-ml-practical/config/data.ts)
      data/etra_demo.sqlite (the synthetic relational database)

Everything here is SYNTHETIC. No trainee, customer or platform data is used.
The pipeline mirrors the bootcamp journey:
  relational DB -> SQL (JOIN + GROUP BY) -> dataset -> cleaning -> feature
  engineering -> train/test split -> classification model -> evaluation -> prediction.
Leakage guard: features use orders strictly BEFORE the cutoff date; the target is
built only from orders in the 30 days AFTER the cutoff. The model is fit on the
training split only; standardisation statistics come from the training split only.
"""

from __future__ import annotations

import json
import math
import os
import sqlite3
from datetime import date, timedelta

import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
os.makedirs(DATA_DIR, exist_ok=True)

SEED = 20261220
rng = np.random.default_rng(SEED)

CUTOFF = date(2026, 10, 1)
LABEL_END = CUTOFF + timedelta(days=30)
HISTORY_START = date(2026, 1, 1)

CITIES = ["Riyadh", "Jeddah", "Dammam", "Makkah", "Madinah", "Abha"]
PRODUCTS = [
    (501, "Books", 45),
    (502, "Electronics", 320),
    (503, "Home", 85),
    (504, "Beauty", 60),
    (505, "Sports", 150),
    (506, "Grocery", 30),
]
PRICE = {p[0]: p[2] for p in PRODUCTS}

# ---------------------------------------------------------------------------
# 1. Hand-authored "visible" rows (shown on screen). They are part of the same
#    database as the generated rows, never a separate example.
# ---------------------------------------------------------------------------
VISIBLE_CUSTOMERS = [
    (1001, "Riyadh", "2025-11-02"),
    (1002, "Jeddah", "2026-01-15"),
    (1003, None, "2026-02-08"),  # missing city at the source -> cleaning step
    (1004, "Dammam", "2026-03-21"),
]
# (order_id, customer_id, product_id, quantity, order_date)
VISIBLE_ORDERS = [
    (7001, 1001, 502, 1, "2026-03-04"),
    (7002, 1002, 504, 1, "2026-03-10"),
    (7003, 1003, 502, 2, "2026-04-01"),
    (7004, 1001, 501, 2, "2026-06-12"),
    (7005, 1004, 503, 2, "2026-06-30"),
    (7006, 1002, 501, 1, "2026-07-22"),
    (7007, 1004, 504, 2, "2026-08-09"),
    (7008, 1004, 501, 1, "2026-09-02"),
    (7009, 1001, 503, 1, "2026-09-18"),
]
# Post-cutoff orders (label window) for the visible customers.
VISIBLE_LABEL_ORDERS = [
    (7010, 1001, 506, 2, "2026-10-09"),
    (7011, 1004, 505, 1, "2026-10-21"),
]

# ---------------------------------------------------------------------------
# 2. Generated population (same schema, same rules).
# ---------------------------------------------------------------------------
N_GENERATED = 1196  # 4 visible + 1196 generated = 1,200 customers


def rand_date(start: date, end: date) -> date:
    span = (end - start).days
    return start + timedelta(days=int(rng.integers(0, span)))


customers = [list(c) for c in VISIBLE_CUSTOMERS]
orders = [list(o) for o in VISIBLE_ORDERS] + [list(o) for o in VISIBLE_LABEL_ORDERS]
next_order = 7012

for i in range(N_GENERATED):
    cid = 1005 + i
    city = None if rng.random() < 0.045 else CITIES[int(rng.integers(0, len(CITIES)))]
    signup = rand_date(date(2025, 6, 1), date(2026, 8, 31))
    customers.append([cid, city, signup.isoformat()])

    engagement = rng.normal(0.0, 1.0)  # latent, never shown to the model
    first = max(signup, HISTORY_START)
    lam = math.exp(0.55 + 0.55 * engagement)
    n_hist = int(rng.poisson(lam))
    hist_dates = sorted(rand_date(first, CUTOFF) for _ in range(n_hist)) if first < CUTOFF else []
    # engaged customers tend to have ordered recently
    if hist_dates and engagement > 0.3 and rng.random() < 0.55:
        hist_dates[-1] = CUTOFF - timedelta(days=int(rng.integers(1, 35)))
        hist_dates.sort()
    for d in hist_dates:
        pid = PRODUCTS[int(rng.integers(0, len(PRODUCTS)))][0]
        qty = int(rng.integers(1, 3))
        orders.append([next_order, cid, pid, qty, d.isoformat()])
        next_order += 1

    # label window: probability of ordering again in the 30 days after cutoff
    recency = (CUTOFF - hist_dates[-1]).days if hist_dates else 270
    logit = -0.35 + 0.9 * engagement - 0.012 * (recency - 60) + rng.normal(0, 0.9)
    if rng.random() < 1 / (1 + math.exp(-logit)):
        d = rand_date(CUTOFF, LABEL_END)
        pid = PRODUCTS[int(rng.integers(0, len(PRODUCTS)))][0]
        orders.append([next_order, cid, pid, 1, d.isoformat()])
        next_order += 1

# ---------------------------------------------------------------------------
# 3. Build the SQLite database.
# ---------------------------------------------------------------------------
db_path = os.path.join(DATA_DIR, "etra_demo.sqlite")
if os.path.exists(db_path):
    os.remove(db_path)
con = sqlite3.connect(db_path)
cur = con.cursor()
cur.executescript(
    """
    CREATE TABLE customers (
      customer_id INTEGER PRIMARY KEY,
      city        TEXT,
      signup_date TEXT NOT NULL
    );
    CREATE TABLE products (
      product_id INTEGER PRIMARY KEY,
      category   TEXT NOT NULL,
      price      REAL NOT NULL
    );
    CREATE TABLE orders (
      order_id     INTEGER PRIMARY KEY,
      customer_id  INTEGER NOT NULL REFERENCES customers(customer_id),
      product_id   INTEGER NOT NULL REFERENCES products(product_id),
      order_date   TEXT NOT NULL,
      total_amount REAL NOT NULL
    );
    """
)
cur.executemany("INSERT INTO customers VALUES (?,?,?)", customers)
cur.executemany("INSERT INTO products VALUES (?,?,?)", PRODUCTS)
cur.executemany(
    "INSERT INTO orders VALUES (?,?,?,?,?)",
    [(o[0], o[1], o[2], o[4], PRICE[o[2]] * o[3]) for o in orders],
)
con.commit()

# ---------------------------------------------------------------------------
# 4. The exact query shown on screen.
# ---------------------------------------------------------------------------
SQL_LINES = [
    "SELECT c.customer_id, c.city,",
    "  COUNT(o.order_id)   AS order_count,",
    "  SUM(o.total_amount) AS total_spent,",
    "  MAX(o.order_date)   AS last_order",
    "FROM customers c",
    "JOIN orders o",
    "  ON o.customer_id = c.customer_id",
    "WHERE o.order_date < '2026-10-01'",
    "GROUP BY c.customer_id, c.city;",
]
SQL = "\n".join(SQL_LINES)
rows = cur.execute(SQL).fetchall()
result_count = len(rows)
by_id = {r[0]: r for r in rows}

# Target: did the customer order again in the 30 days after the cutoff?
label_rows = cur.execute(
    """
    SELECT DISTINCT customer_id FROM orders
    WHERE order_date >= '2026-10-01' AND order_date < ?
    """,
    (LABEL_END.isoformat(),),
).fetchall()
returned = {r[0] for r in label_rows}

# ---------------------------------------------------------------------------
# 5. Cleaning + feature engineering.
# ---------------------------------------------------------------------------
missing_city = sum(1 for r in rows if r[1] is None)
dataset = []
for cid, city, n, spent, last in rows:
    city_clean = city if city is not None else "Unknown"
    last_d = date.fromisoformat(last)
    dataset.append(
        {
            "customer_id": cid,
            "city": city_clean,
            "order_count": int(n),
            "total_spent": float(spent),
            "avg_order": round(float(spent) / int(n), 2),
            "days_since_last": (CUTOFF - last_d).days,
            "returned_30d": 1 if cid in returned else 0,
        }
    )

# ---------------------------------------------------------------------------
# 6. Train / test split (80/20), standardise on train only, logistic regression.
# ---------------------------------------------------------------------------
NUM = ["order_count", "total_spent", "avg_order", "days_since_last"]
CITY_LEVELS = sorted({d["city"] for d in dataset})


def featurise(d):
    x = [d["order_count"], math.log1p(d["total_spent"]), math.log1p(d["avg_order"]), d["days_since_last"]]
    x += [1.0 if d["city"] == c else 0.0 for c in CITY_LEVELS[1:]]
    return x


visible_ids = {1001, 1002, 1003, 1004}
idx = np.arange(len(dataset))
rng_split = np.random.default_rng(SEED + 1)
rng_split.shuffle(idx)
n_test = int(round(len(dataset) * 0.2))
# keep the on-screen customers in the held-out test split (unseen during training)
visible_idx = [i for i, d in enumerate(dataset) if d["customer_id"] in visible_ids]
others = [int(i) for i in idx if int(i) not in visible_idx]
test_set = set(visible_idx) | set(others[: n_test - len(visible_idx)])

train_i = [i for i in range(len(dataset)) if i not in test_set]
test_i = sorted(test_set)
X = np.array([featurise(d) for d in dataset], dtype=float)
y = np.array([d["returned_30d"] for d in dataset], dtype=float)
mu = X[train_i, :4].mean(axis=0)
sd = X[train_i, :4].std(axis=0)
Xs = X.copy()
Xs[:, :4] = (X[:, :4] - mu) / sd
Xs = np.hstack([np.ones((len(Xs), 1)), Xs])

w = np.zeros(Xs.shape[1])
lr, l2 = 0.3, 0.01
loss_curve = []
Xtr, ytr = Xs[train_i], y[train_i]
for step in range(400):
    p = 1 / (1 + np.exp(-Xtr @ w))
    loss = -np.mean(ytr * np.log(p + 1e-12) + (1 - ytr) * np.log(1 - p + 1e-12))
    if step % 10 == 0:
        loss_curve.append(round(float(loss), 4))
    grad = Xtr.T @ (p - ytr) / len(ytr) + l2 * np.r_[0, w[1:]]
    w -= lr * grad

proba = 1 / (1 + np.exp(-Xs @ w))
pred = (proba >= 0.5).astype(int)
yt, pt = y[test_i].astype(int), pred[test_i]
acc = float((yt == pt).mean())
baseline_class = int(round(y[train_i].mean()))
baseline_acc = float((yt == baseline_class).mean())
tp = int(((pt == 1) & (yt == 1)).sum())
tn = int(((pt == 0) & (yt == 0)).sum())
fp = int(((pt == 1) & (yt == 0)).sum())
fn = int(((pt == 0) & (yt == 1)).sum())
precision = tp / (tp + fp) if tp + fp else 0.0
recall = tp / (tp + fn) if tp + fn else 0.0

coef = {name: round(float(w[1 + k]), 3) for k, name in enumerate(NUM)}

# recency analysis (chart in the dataset phase) — on the training split only
buckets = [("0–30", 0, 30), ("31–90", 31, 90), ("91–180", 91, 180), ("180+", 181, 10_000)]
recency_chart = []
for label, lo, hi in buckets:
    members = [dataset[i] for i in train_i if lo <= dataset[i]["days_since_last"] <= hi]
    rate = sum(m["returned_30d"] for m in members) / len(members) if members else 0.0
    recency_chart.append({"bucket": label, "n": len(members), "returnRate": round(rate, 3)})

visible_dataset = [dict(d, proba=round(float(proba[i]), 3), pred=int(pred[i]))
                   for i, d in enumerate(dataset) if d["customer_id"] in visible_ids]

out = {
    "_note": "SYNTHETIC illustrative data generated by scripts/build_dataset.py (seed %d). Not real customers." % SEED,
    "seed": SEED,
    "cutoff": CUTOFF.isoformat(),
    "labelWindowEnd": LABEL_END.isoformat(),
    "tables": {
        "customers": {"rowCount": len(customers), "columns": ["customer_id", "city", "signup_date"],
                      "rows": [list(c) for c in VISIBLE_CUSTOMERS]},
        "orders": {"rowCount": len(orders), "columns": ["order_id", "customer_id", "product_id", "order_date", "total_amount"],
                   "rows": sorted([[o[0], o[1], o[2], o[4], PRICE[o[2]] * o[3]] for o in VISIBLE_ORDERS], key=lambda r: (r[1], r[3]))},
        "products": {"rowCount": len(PRODUCTS), "columns": ["product_id", "category", "price"],
                     "rows": [list(p) for p in PRODUCTS[:4]]},
    },
    "sql": SQL_LINES,
    "queryResult": {"rowCount": result_count, "columns": ["customer_id", "city", "order_count", "total_spent", "last_order"],
                    "rows": [list(by_id[c]) for c in sorted(visible_ids)]},
    "cleaning": {"missingCityRows": missing_city, "fill": "Unknown"},
    "dataset": {"rowCount": len(dataset), "featureColumns": NUM, "target": "returned_30d",
                "positiveRate": round(float(y.mean()), 3), "rows": visible_dataset},
    "recencyChart": recency_chart,
    "model": {
        "type": "classification",
        "implementation": "L2-regularised logistic regression, batch gradient descent (numpy) — used only to compute illustrative numbers",
        "trainRows": len(train_i), "testRows": len(test_i),
        "lossCurve": loss_curve,
        "accuracy": round(acc, 3), "baselineAccuracy": round(baseline_acc, 3),
        "precision": round(precision, 3), "recall": round(recall, 3),
        "confusion": {"tp": tp, "tn": tn, "fp": fp, "fn": fn},
        "coefficients": coef,
    },
}
with open(os.path.join(DATA_DIR, "pipeline.json"), "w", encoding="utf-8") as f:
    json.dump(out, f, ensure_ascii=False, indent=2)

# ---------------------------------------------------------------------------
# 7. Self-checks (fail loudly if what is shown does not match the data).
# ---------------------------------------------------------------------------
expected = {1001: (3, 495.0, "2026-09-18"), 1002: (2, 105.0, "2026-07-22"),
            1003: (1, 640.0, "2026-04-01"), 1004: (3, 335.0, "2026-09-02")}
for cid, (n, s, last) in expected.items():
    r = by_id[cid]
    assert (r[2], r[3], r[4]) == (n, s, last), (cid, r)
vis_orders = [o for o in out["tables"]["orders"]["rows"]]
for cid in visible_ids:
    mine = [o for o in vis_orders if o[1] == cid]
    assert len(mine) == by_id[cid][2], "visible orders table must contain every pre-cutoff order of visible customers"
    assert sum(o[4] for o in mine) == by_id[cid][3]
assert all(o[3] < CUTOFF.isoformat() for o in vis_orders)
assert set(test_i).isdisjoint(train_i)
print(json.dumps({k: out["model"][k] for k in ["trainRows", "testRows", "accuracy", "baselineAccuracy", "precision", "recall", "confusion", "coefficients"]}, ensure_ascii=False, indent=1))
print("result rows", result_count, "missing city", missing_city, "positive rate", out["dataset"]["positiveRate"])
print(json.dumps(visible_dataset, ensure_ascii=False))
print(json.dumps(recency_chart, ensure_ascii=False))
