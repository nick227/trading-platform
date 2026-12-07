-- P3 evidence provenance: what a research run was offered and cited (tradeloom-evidence-usage/v1). Additive, nullable.
ALTER TABLE `ResearchRun` ADD COLUMN `evidence` JSON NULL;
