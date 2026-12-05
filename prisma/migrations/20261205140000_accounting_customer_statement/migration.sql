BEGIN;
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action", "createdAt")
SELECT 'accounting_customer_statement_' || v.action || '_20261205', 'accounting.customer_statement.' || v.action, v.name, m."id", 'customer_statement', v.action, CURRENT_TIMESTAMP
FROM (VALUES ('view','مشاهده صورتحساب مشتریان'),('print','چاپ صورتحساب مشتریان')) AS v(action,name)
JOIN "Module" m ON m."key"='accounting' ON CONFLICT DO NOTHING;
COMMIT;
