CREATE TABLE "message_numbers" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"phone" text,
	"phone_hash" text,
	"verified_at" timestamp with time zone,
	"sms_on" boolean DEFAULT false NOT NULL,
	"whatsapp_on" boolean DEFAULT false NOT NULL,
	"consented_at" timestamp with time zone,
	"pending_phone" text,
	"code_hash" text,
	"code_expires" timestamp with time zone,
	"code_tries" integer DEFAULT 0 NOT NULL,
	"code_sent_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "message_numbers" ADD CONSTRAINT "message_numbers_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_numbers_hash" ON "message_numbers" USING btree ("phone_hash");