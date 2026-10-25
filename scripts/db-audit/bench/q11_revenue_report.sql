SELECT date_trunc('day', "paidAt") d, sum(amount), count(*) FROM payments WHERE status = 'PAID' AND "paidAt" >= now() - interval '30 days' GROUP BY 1 ORDER BY 1;
