#!/usr/bin/env python3
"""Runs the on-screen query (config/dataset.ts) on SQLite over the on-screen rows and checks the on-screen result."""
import os, re, sqlite3, json
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
src = open(os.path.join(ROOT, 'src/campaigns/sql-ml-launch/config/dataset.ts'), encoding='utf-8').read()
def block(name):
    m = re.search(rf"export const {name}(?:: Table)? = \{{(.*?)\n\}}", src, re.S); body = m.group(1)
    rows = re.search(r"rows: \[(.*)\]", body, re.S).group(1)
    return [[None if v == 'null' else v.strip("'") for v in re.findall(r"'[^']*'|null", r)] for r in re.findall(r"\[([^\[\]]*)\]", rows)]
query = '\n'.join(re.findall(r"^  '(.*)',$", re.search(r"export const QUERY = \[(.*?)\]", src, re.S).group(1), re.M))
db = sqlite3.connect(':memory:')
db.execute('CREATE TABLE customers (customer_id INTEGER PRIMARY KEY, city TEXT)')
db.execute('CREATE TABLE products (product_id TEXT PRIMARY KEY, category TEXT)')
db.execute('CREATE TABLE orders (order_id INTEGER PRIMARY KEY, customer_id INTEGER REFERENCES customers, product_id TEXT REFERENCES products, amount INTEGER)')
db.executemany('INSERT INTO customers VALUES (?,?)', block('customers'))
db.executemany('INSERT INTO products VALUES (?,?)', block('products'))
db.executemany('INSERT INTO orders VALUES (?,?,?,?)', block('orders'))
got = [[str(c) if c is not None else None for c in r] for r in db.execute(query + '').fetchall()]
got.sort(key=lambda r: int(r[0]))
want = block('result')
print(query); print('result:', got)
assert got == want, ('MISMATCH', got, want)
feat = re.search(r"values: \[(.*?)\]", re.search(r"export const FEATURE = \{(.*?)\}", src, re.S).group(1)).group(1)
feat = [float(v.strip("' ")) for v in feat.split(',')]
assert feat == [int(r[3]) / int(r[2]) for r in got], feat
print('OK — query valid, on-screen result and avg_order match')
