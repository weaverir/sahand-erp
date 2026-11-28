ALTER TABLE "RoutingStep" ADD COLUMN "operatorReview" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "RoutingStep" ADD CONSTRAINT "RoutingStep_operator_review_no_qc" CHECK (NOT ("operatorReview" AND "requiresQC"));
