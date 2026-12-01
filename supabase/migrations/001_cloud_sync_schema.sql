-- IronPulse Cloud Sync & Better Auth Schema Migration
-- Target: Supabase PostgreSQL 15+
-- Feature: 001-cloud-data-sync
--
-- Security model (Defense-in-Depth):
-- 1. All reads/writes occur through Next.js App Router Route Handlers after Better Auth session verification.
-- 2. Every table enables Row Level Security (RLS) with no permissive policies for anon/authenticated roles,
--    blocking direct access through Supabase PostgREST.

BEGIN;

-- ============================================================================
-- 1. Better Auth Core Tables
-- ============================================================================

CREATE TABLE IF NOT EXISTS "user" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "emailVerified" BOOLEAN NOT NULL DEFAULT FALSE,
  "image" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" TEXT PRIMARY KEY,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "token" TEXT NOT NULL UNIQUE,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "ipAddress" TEXT,
  "userAgent" TEXT,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");

CREATE TABLE IF NOT EXISTS "account" (
  "id" TEXT PRIMARY KEY,
  "accountId" TEXT NOT NULL,
  "providerId" TEXT NOT NULL,
  "userId" TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  "accessToken" TEXT,
  "refreshToken" TEXT,
  "idToken" TEXT,
  "accessTokenExpiresAt" TIMESTAMPTZ,
  "refreshTokenExpiresAt" TIMESTAMPTZ,
  "scope" TEXT,
  "password" TEXT,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");

CREATE TABLE IF NOT EXISTS "verification" (
  "id" TEXT PRIMARY KEY,
  "identifier" TEXT NOT NULL,
  "value" TEXT NOT NULL,
  "expiresAt" TIMESTAMPTZ NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");

CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" TEXT PRIMARY KEY,
  "key" TEXT NOT NULL UNIQUE,
  "count" INTEGER NOT NULL DEFAULT 0,
  "lastRequest" BIGINT NOT NULL
);

CREATE INDEX IF NOT EXISTS "rateLimit_key_idx" ON "rateLimit" ("key");

-- ============================================================================
-- 2. IronPulse Domain Tables (All scoped by user_id with LWW + Soft Delete)
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_preferences (
  user_id TEXT PRIMARY KEY REFERENCES "user"("id") ON DELETE CASCADE,
  settings JSONB NOT NULL DEFAULT '{}'::jsonb,
  deleted_exercise_ids TEXT[] NOT NULL DEFAULT '{}'::text[],
  nutrition_profile JSONB NOT NULL DEFAULT '{}'::jsonb,
  nutrition_goals JSONB NOT NULL DEFAULT '{}'::jsonb,
  nutrition_ai_report_prompt TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS custom_exercises (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS custom_exercises_user_updated_idx
  ON custom_exercises (user_id, updated_at);

CREATE TABLE IF NOT EXISTS routine_folders (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS routine_folders_user_updated_idx
  ON routine_folders (user_id, updated_at);

CREATE TABLE IF NOT EXISTS routines (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  folder_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  exercises JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS routines_user_updated_idx
  ON routines (user_id, updated_at);

CREATE TABLE IF NOT EXISTS workout_sessions (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  title TEXT NOT NULL,
  routine_id TEXT,
  start_time TIMESTAMPTZ NOT NULL,
  end_time TIMESTAMPTZ NOT NULL,
  duration_seconds INTEGER NOT NULL CHECK (duration_seconds >= 0),
  description TEXT NOT NULL DEFAULT '',
  photo_url TEXT,
  exercises JSONB NOT NULL DEFAULT '[]'::jsonb,
  total_volume_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  total_sets INTEGER NOT NULL DEFAULT 0,
  pr_count INTEGER NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS workout_sessions_user_updated_idx
  ON workout_sessions (user_id, updated_at);
CREATE INDEX IF NOT EXISTS workout_sessions_user_start_idx
  ON workout_sessions (user_id, start_time DESC);

CREATE TABLE IF NOT EXISTS body_measurements (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS body_measurements_user_updated_idx
  ON body_measurements (user_id, updated_at);

CREATE TABLE IF NOT EXISTS progress_photos (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  weight_kg DOUBLE PRECISION NOT NULL DEFAULT 0,
  caption TEXT NOT NULL DEFAULT '',
  pose TEXT NOT NULL CHECK (pose IN ('Frente', 'Costas', 'Perfil')),
  storage_path TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS progress_photos_user_updated_idx
  ON progress_photos (user_id, updated_at);
CREATE INDEX IF NOT EXISTS progress_photos_user_active_idx
  ON progress_photos (user_id) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS custom_foods (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS custom_foods_user_updated_idx
  ON custom_foods (user_id, updated_at);

CREATE TABLE IF NOT EXISTS food_logs (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  date TEXT NOT NULL,
  meal_slot TEXT NOT NULL CHECK (meal_slot IN ('breakfast', 'lunch', 'dinner', 'snacks')),
  payload JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS food_logs_user_updated_idx
  ON food_logs (user_id, updated_at);
CREATE INDEX IF NOT EXISTS food_logs_user_date_idx
  ON food_logs (user_id, date);

CREATE TABLE IF NOT EXISTS water_logs (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  date TEXT NOT NULL,
  water_ml INTEGER NOT NULL CHECK (water_ml >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, date)
);

CREATE INDEX IF NOT EXISTS water_logs_user_updated_idx
  ON water_logs (user_id, updated_at);

CREATE TABLE IF NOT EXISTS saved_meals (
  user_id TEXT NOT NULL REFERENCES "user"("id") ON DELETE CASCADE,
  id TEXT NOT NULL,
  name TEXT NOT NULL,
  default_meal_slot TEXT,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  deleted_at TIMESTAMPTZ,
  PRIMARY KEY (user_id, id)
);

CREATE INDEX IF NOT EXISTS saved_meals_user_updated_idx
  ON saved_meals (user_id, updated_at);

-- ============================================================================
-- 3. Row Level Security (Deny-All for anon/authenticated PostgREST access)
-- ============================================================================

ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "verification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rateLimit" ENABLE ROW LEVEL SECURITY;

ALTER TABLE user_preferences ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_exercises ENABLE ROW LEVEL SECURITY;
ALTER TABLE routine_folders ENABLE ROW LEVEL SECURITY;
ALTER TABLE routines ENABLE ROW LEVEL SECURITY;
ALTER TABLE workout_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE body_measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE progress_photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE custom_foods ENABLE ROW LEVEL SECURITY;
ALTER TABLE food_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE water_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE saved_meals ENABLE ROW LEVEL SECURITY;

COMMIT;
