CREATE TYPE "public"."diet" AS ENUM('veg', 'jain', 'eggetarian', 'nonveg');--> statement-breakpoint
CREATE TYPE "public"."dish_veg_type" AS ENUM('veg', 'egg', 'nonveg');--> statement-breakpoint
CREATE TABLE "auth_rate_limits" (
	"bucket_hash" varchar(64) NOT NULL,
	"action" varchar(32) NOT NULL,
	"hit_count" integer NOT NULL,
	"window_started_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "auth_rate_limits_pk" PRIMARY KEY("bucket_hash","action"),
	CONSTRAINT "auth_rate_limits_bucket_hash_length" CHECK (length("auth_rate_limits"."bucket_hash") = 64),
	CONSTRAINT "auth_rate_limits_hit_count_positive" CHECK ("auth_rate_limits"."hit_count" > 0)
);
--> statement-breakpoint
CREATE TABLE "dishes" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"restaurant_id" varchar(32) NOT NULL,
	"name" text NOT NULL,
	"veg_type" "dish_veg_type" NOT NULL,
	"jain_friendly" boolean NOT NULL,
	"spice_level" integer NOT NULL,
	"allergens" text[] DEFAULT '{}'::text[] NOT NULL,
	"price" integer NOT NULL,
	"prep_minutes" integer NOT NULL,
	"rating" real NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dishes_spice_level_range" CHECK ("dishes"."spice_level" BETWEEN 0 AND 5),
	CONSTRAINT "dishes_price_positive" CHECK ("dishes"."price" > 0),
	CONSTRAINT "dishes_prep_minutes_positive" CHECK ("dishes"."prep_minutes" > 0),
	CONSTRAINT "dishes_rating_range" CHECK ("dishes"."rating" BETWEEN 0 AND 5)
);
--> statement-breakpoint
CREATE TABLE "mcp_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "mcp_tokens_hash_length" CHECK (length("mcp_tokens"."token_hash") = 64)
);
--> statement-breakpoint
CREATE TABLE "restaurants" (
	"id" varchar(32) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"city" varchar(120) NOT NULL,
	"cuisine" varchar(120) NOT NULL,
	"description" text NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"rating" real NOT NULL,
	"open_hours" varchar(120) NOT NULL,
	"is_open" boolean NOT NULL,
	"price_band" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "restaurants_rating_range" CHECK ("restaurants"."rating" BETWEEN 0 AND 5),
	CONSTRAINT "restaurants_price_band_range" CHECK ("restaurants"."price_band" BETWEEN 1 AND 4),
	CONSTRAINT "restaurants_latitude_range" CHECK ("restaurants"."lat" BETWEEN -90 AND 90),
	CONSTRAINT "restaurants_longitude_range" CHECK ("restaurants"."lng" BETWEEN -180 AND 180)
);
--> statement-breakpoint
CREATE TABLE "user_allergens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"allergen" varchar(80) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_allergens_normalized" CHECK ("user_allergens"."allergen" = lower(btrim("user_allergens"."allergen")) AND length("user_allergens"."allergen") > 0)
);
--> statement-breakpoint
CREATE TABLE "user_dietary_preferences" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"diet" "diet" DEFAULT 'veg' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "user_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"city" varchar(120),
	"address" varchar(500),
	"latitude" double precision,
	"longitude" double precision,
	"default_budget" integer DEFAULT 500 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_profiles_budget_nonnegative" CHECK ("user_profiles"."default_budget" >= 0),
	CONSTRAINT "user_profiles_coordinates_pair" CHECK (("user_profiles"."latitude" IS NULL) = ("user_profiles"."longitude" IS NULL)),
	CONSTRAINT "user_profiles_latitude_range" CHECK ("user_profiles"."latitude" IS NULL OR ("user_profiles"."latitude" BETWEEN -90 AND 90)),
	CONSTRAINT "user_profiles_longitude_range" CHECK ("user_profiles"."longitude" IS NULL OR ("user_profiles"."longitude" BETWEEN -180 AND 180))
);
--> statement-breakpoint
CREATE TABLE "user_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"revoked_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_sessions_token_hash_length" CHECK (length("user_sessions"."token_hash") = 64)
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(320) NOT NULL,
	"password_hash" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_normalized" CHECK ("users"."email" = lower(btrim("users"."email"))),
	CONSTRAINT "users_email_nonempty" CHECK (length("users"."email") > 0)
);
--> statement-breakpoint
ALTER TABLE "dishes" ADD CONSTRAINT "dishes_restaurant_id_restaurants_id_fk" FOREIGN KEY ("restaurant_id") REFERENCES "public"."restaurants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_tokens" ADD CONSTRAINT "mcp_tokens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_allergens" ADD CONSTRAINT "user_allergens_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_dietary_preferences" ADD CONSTRAINT "user_dietary_preferences_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_profiles" ADD CONSTRAINT "user_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "auth_rate_limits_updated_idx" ON "auth_rate_limits" USING btree ("updated_at");--> statement-breakpoint
CREATE INDEX "dishes_restaurant_idx" ON "dishes" USING btree ("restaurant_id");--> statement-breakpoint
CREATE INDEX "dishes_veg_price_idx" ON "dishes" USING btree ("veg_type","price");--> statement-breakpoint
CREATE INDEX "dishes_jain_friendly_idx" ON "dishes" USING btree ("jain_friendly");--> statement-breakpoint
CREATE INDEX "dishes_allergens_gin_idx" ON "dishes" USING gin ("allergens");--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_tokens_hash_unique" ON "mcp_tokens" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "mcp_tokens_user_expiry_idx" ON "mcp_tokens" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE INDEX "restaurants_city_idx" ON "restaurants" USING btree ("city");--> statement-breakpoint
CREATE INDEX "restaurants_cuisine_idx" ON "restaurants" USING btree ("cuisine");--> statement-breakpoint
CREATE INDEX "restaurants_open_city_idx" ON "restaurants" USING btree ("city","is_open");--> statement-breakpoint
CREATE UNIQUE INDEX "user_allergens_user_allergen_unique" ON "user_allergens" USING btree ("user_id","allergen");--> statement-breakpoint
CREATE INDEX "user_allergens_user_idx" ON "user_allergens" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_dietary_preferences_user_unique" ON "user_dietary_preferences" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_profiles_user_unique" ON "user_profiles" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "user_sessions_token_hash_unique" ON "user_sessions" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "user_sessions_user_expiry_idx" ON "user_sessions" USING btree ("user_id","expires_at");--> statement-breakpoint
CREATE UNIQUE INDEX "users_email_unique" ON "users" USING btree ("email");