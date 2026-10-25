\set s random(1, 4)
SELECT p.*, u.email FROM payments p JOIN users u ON u.id = p."userId" WHERE p.status = (ARRAY['PAID','PENDING','FAILED','REFUNDED'])[:s]::"PaymentStatus" ORDER BY p."createdAt" DESC LIMIT 20 OFFSET 0;
