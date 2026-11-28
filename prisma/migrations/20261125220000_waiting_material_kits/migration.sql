-- Add an explicit non-issuable state; no existing stock or kit is rewritten.
ALTER TYPE "MaterialKitStatus" ADD VALUE 'WAITING_MATERIALS' AFTER 'PREPARED';
