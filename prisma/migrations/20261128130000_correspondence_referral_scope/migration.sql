-- New explicit permissions only. Existing letters, assignments and grants remain unchanged.
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-referral-v1-' || v.action, 'correspondence.referral.' || v.action, v.name, m."id", 'referral', v.action
FROM "Module" m CROSS JOIN (VALUES
 ('skip_up', 'ارجاع با عبور از مدیر مستقیم'),
 ('down', 'ارجاع به زیرمجموعه'),
 ('cross_unit', 'ارجاع به واحد دیگر'),
 ('same_unit', 'ارجاع به همکار خارج از زنجیره')
) AS v(action, name) WHERE m."key" = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
