-- Durable, addressed workflow history. No historical cancellation is inferred.
ALTER TYPE "CorrespondenceAction" ADD VALUE 'REFERRAL_CANCELLED';
ALTER TYPE "CorrespondenceAction" ADD VALUE 'WORKFLOW_GROUP_REJECTED';
