-- Additive only: a new export format and two nullable project columns.
ALTER TYPE "ExportFormat" ADD VALUE 'labels_pdf';

ALTER TABLE "projects" ADD COLUMN "cut_revision" INTEGER;
ALTER TABLE "projects" ADD COLUMN "cut_at" TIMESTAMP(3);
