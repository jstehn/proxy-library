-- Trigram GIN indexes for card text, type line, and name searches (Project #46, task #432).
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.printing_faces_text(faces jsonb)
RETURNS text
LANGUAGE sql
IMMUTABLE
PARALLEL SAFE
AS $$
  SELECT coalesce(string_agg(face->>'text', E'\n'), '')
  FROM jsonb_array_elements(faces) AS face;
$$;--> statement-breakpoint
CREATE INDEX "printings_faces_text_trgm_idx"
  ON "printings" USING gin (public.printing_faces_text("faces") gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "printings_type_line_trgm_idx"
  ON "printings" USING gin ("type_line" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "printings_name_trgm_idx"
  ON "printings" USING gin ("name" gin_trgm_ops);
