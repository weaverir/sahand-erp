-- Design-time storage only. Published versions are append-only in the API.
CREATE TABLE "CorrespondenceWorkflowTemplate" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "definition" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "publishedVersion" INTEGER NOT NULL DEFAULT 0,
  "createdByUserId" TEXT NOT NULL,
  "updatedByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CorrespondenceWorkflowTemplate_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "CorrespondenceWorkflowTemplate_updatedAt_id_idx" ON "CorrespondenceWorkflowTemplate"("updatedAt", "id");
CREATE TABLE "CorrespondenceWorkflowVersion" (
  "templateId" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "definition" JSONB NOT NULL,
  "publishedByUserId" TEXT NOT NULL,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CorrespondenceWorkflowVersion_pkey" PRIMARY KEY ("templateId", "version"),
  CONSTRAINT "CorrespondenceWorkflowVersion_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "CorrespondenceWorkflowTemplate"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
INSERT INTO "Permission" ("id", "key", "name", "moduleId", "resource", "action")
SELECT p.id, p.key, p.name, m.id, 'referral', p.action
FROM "Module" m CROSS JOIN (VALUES
  ('office-workflow-view-v1', 'correspondence.referral.workflow_view', 'مشاهده الگوهای گردش نامه', 'workflow_view'),
  ('office-workflow-edit-v1', 'correspondence.referral.workflow_edit', 'طراحی الگوهای گردش نامه', 'workflow_edit'),
  ('office-workflow-publish-v1', 'correspondence.referral.workflow_publish', 'انتشار الگوهای گردش نامه', 'workflow_publish')
) AS p(id,key,name,action) WHERE m.key = 'correspondence'
ON CONFLICT ("key") DO NOTHING;
