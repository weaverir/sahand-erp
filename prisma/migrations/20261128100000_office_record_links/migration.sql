CREATE TYPE "OfficeRecordKind" AS ENUM ('WORK_ORDER','SALES_ORDER','PURCHASE_REQUEST','MAINTENANCE','PERSONNEL','QUALITY_INSPECTION');
CREATE TABLE "OfficeRecordLink" (
  "id" TEXT NOT NULL,
  "letterId" TEXT,
  "taskId" TEXT,
  "kind" "OfficeRecordKind" NOT NULL,
  "recordId" TEXT NOT NULL,
  "createdByUserId" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OfficeRecordLink_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "OfficeRecordLink_one_parent" CHECK (("letterId" IS NOT NULL) <> ("taskId" IS NOT NULL)),
  CONSTRAINT "OfficeRecordLink_letterId_fkey" FOREIGN KEY ("letterId") REFERENCES "CorrespondenceLetter"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "OfficeRecordLink_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OfficeTask"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "OfficeRecordLink_letterId_kind_recordId_key" ON "OfficeRecordLink"("letterId","kind","recordId");
CREATE UNIQUE INDEX "OfficeRecordLink_taskId_kind_recordId_key" ON "OfficeRecordLink"("taskId","kind","recordId");
CREATE INDEX "OfficeRecordLink_kind_recordId_idx" ON "OfficeRecordLink"("kind","recordId");
