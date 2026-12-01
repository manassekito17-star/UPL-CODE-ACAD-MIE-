import "server-only";
import { cache } from "react";
import { createClient } from "@/lib/supabase/server";

/**
 * Le compte connecté n'a pas encore indiqué son université (inscription Google…).
 * Sans la colonne (base pas encore mise à jour), on ne demande rien.
 */
export const needsUniversity = cache(async (userId: string): Promise<boolean> => {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("university").eq("id", userId).maybeSingle();
  if (error || !data) return false;
  return !(data as { university: string | null }).university;
});
