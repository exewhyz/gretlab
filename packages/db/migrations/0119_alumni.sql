CREATE TABLE "alumni" (
	"org_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"passing_year" integer,
	"branch" text DEFAULT '' NOT NULL,
	"source" text DEFAULT 'graduated' NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"role" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"higher_studies" text DEFAULT '' NOT NULL,
	"linkedin" text DEFAULT '' NOT NULL,
	"note" text DEFAULT '' NOT NULL,
	"phone" text,
	"listed" boolean DEFAULT false NOT NULL,
	"contactable" boolean DEFAULT false NOT NULL,
	"profile_updated_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alumni_org_id_user_id_pk" PRIMARY KEY("org_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "alumni_interests" (
	"post_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "alumni_interests_post_id_user_id_pk" PRIMARY KEY("post_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "alumni_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"author_id" uuid,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"company" text DEFAULT '' NOT NULL,
	"job_type" text DEFAULT '' NOT NULL,
	"location" text DEFAULT '' NOT NULL,
	"apply" text DEFAULT '' NOT NULL,
	"closes_on" text,
	"starts_at" timestamp with time zone,
	"ends_at" timestamp with time zone,
	"link" text DEFAULT '' NOT NULL,
	"hidden" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "alumni" ADD CONSTRAINT "alumni_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alumni" ADD CONSTRAINT "alumni_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alumni_interests" ADD CONSTRAINT "alumni_interests_post_id_alumni_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."alumni_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alumni_interests" ADD CONSTRAINT "alumni_interests_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alumni_posts" ADD CONSTRAINT "alumni_posts_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "alumni_posts" ADD CONSTRAINT "alumni_posts_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "alumni_org_year" ON "alumni" USING btree ("org_id","passing_year");--> statement-breakpoint
CREATE INDEX "alumni_posts_org" ON "alumni_posts" USING btree ("org_id","created_at");--> statement-breakpoint
-- Everyone already marked graduated becomes an alumnus: their latest graduating year, and the
-- name of the top group above the class they graduated from.
WITH RECURSIVE up AS (
  SELECT id, id AS top, parent_id, name FROM org_groups
  UNION ALL
  SELECT up.id, g.id, g.parent_id, g.name FROM up JOIN org_groups g ON g.id = up.parent_id
),
tops AS (SELECT id, name FROM up WHERE parent_id IS NULL),
grads AS (
  SELECT DISTINCT ON (e.org_id, e.user_id) e.org_id, e.user_id, e.group_id,
    extract(year FROM y.ends_on::date)::int AS passing_year
  FROM enrolments e JOIN academic_years y ON y.id = e.year_id
  WHERE e.status = 'graduated'
  ORDER BY e.org_id, e.user_id, y.starts_on DESC
)
INSERT INTO alumni (org_id, user_id, passing_year, branch, source)
SELECT g.org_id, g.user_id, g.passing_year, coalesce(t.name, ''), 'graduated'
FROM grads g LEFT JOIN tops t ON t.id = g.group_id
ON CONFLICT DO NOTHING;
