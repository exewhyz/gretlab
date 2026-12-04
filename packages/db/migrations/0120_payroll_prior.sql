ALTER TABLE "staff_pay" ADD COLUMN "prior_fy" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_pay" ADD COLUMN "prior_taxable" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_pay" ADD COLUMN "prior_tds" integer DEFAULT 0 NOT NULL;