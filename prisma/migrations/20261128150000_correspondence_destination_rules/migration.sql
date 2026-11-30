-- Narrow existing grants without modifying previous assignments or letters.
CREATE TABLE "CorrespondenceDestinationRule" (
    "assignmentId" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "unitIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "targetAssignmentIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "version" INTEGER NOT NULL DEFAULT 1,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "CorrespondenceDestinationRule_pkey" PRIMARY KEY ("assignmentId", "action"),
    CONSTRAINT "CorrespondenceDestinationRule_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "EmployeeAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "CorrespondenceDestinationRule_action_check" CHECK ("action" IN ('skip_up','down','cross_unit','same_unit','direct_send')),
    CONSTRAINT "CorrespondenceDestinationRule_mode_check" CHECK ("mode" IN ('ALL','SELECTED','DIRECT_REPORTS','NONE')),
    CONSTRAINT "CorrespondenceDestinationRule_version_check" CHECK ("version" > 0)
);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT 'office-direct-send-v1', 'correspondence.referral.direct_send', 'ارسال اولیه مستقیم به مقصد مجاز', "id", 'referral', 'direct_send'
FROM "Module" WHERE "key" = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
