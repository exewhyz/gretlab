CREATE TABLE "accreditation_programs" (
	"org_id" uuid NOT NULL,
	"group_id" uuid PRIMARY KEY NOT NULL,
	"level" text NOT NULL,
	"duration_years" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "program_intakes" (
	"group_id" uuid NOT NULL,
	"year_id" uuid NOT NULL,
	"sanctioned" integer NOT NULL,
	CONSTRAINT "program_intakes_group_id_year_id_pk" PRIMARY KEY("group_id","year_id")
);
--> statement-breakpoint
ALTER TABLE "placement_profiles" ADD COLUMN "progression" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "placement_profiles" ADD COLUMN "progression_note" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "student_records" ADD COLUMN "category" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "student_records" ADD COLUMN "home_state" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "accreditation_programs" ADD CONSTRAINT "accreditation_programs_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "accreditation_programs" ADD CONSTRAINT "accreditation_programs_group_id_org_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."org_groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_intakes" ADD CONSTRAINT "program_intakes_group_id_accreditation_programs_group_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."accreditation_programs"("group_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "program_intakes" ADD CONSTRAINT "program_intakes_year_id_academic_years_id_fk" FOREIGN KEY ("year_id") REFERENCES "public"."academic_years"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "accreditation_programs_org" ON "accreditation_programs" USING btree ("org_id");