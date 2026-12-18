-- ============================================================================
-- COMPASS — Tabel OPSIONAL untuk fitur Serah-Terima Pendamping (nama pemberi obat)
-- File ini BARU dan terpisah dari schema.sql. Tidak mengubah tabel yang sudah ada.
--
-- Cara pakai: Supabase Dashboard -> SQL Editor -> New Query -> Paste -> Run
-- Jika tabel ini belum dibuat, aplikasi tetap berjalan normal: nama pemberi hanya
-- tersimpan di HP masing-masing (tidak terlihat di HP pendamping lain).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.compass_med_givers (
  med_event_id TEXT PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  given_by TEXT NOT NULL CHECK (char_length(given_by) <= 60),
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_compass_med_givers_user ON public.compass_med_givers(user_id);

ALTER TABLE public.compass_med_givers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "med_givers_select_own" ON public.compass_med_givers;
CREATE POLICY "med_givers_select_own" ON public.compass_med_givers FOR SELECT USING (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_givers_insert_own" ON public.compass_med_givers;
CREATE POLICY "med_givers_insert_own" ON public.compass_med_givers FOR INSERT WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_givers_update_own" ON public.compass_med_givers;
CREATE POLICY "med_givers_update_own" ON public.compass_med_givers FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
DROP POLICY IF EXISTS "med_givers_delete_own" ON public.compass_med_givers;
CREATE POLICY "med_givers_delete_own" ON public.compass_med_givers FOR DELETE USING (auth.uid() = user_id);
