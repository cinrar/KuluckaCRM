import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export const supabaseUrl =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  "https://gengciozlkswnqpjobjt.supabase.co";
export const supabaseAnonKey =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImdlbmdjaW96bGtzd25xcGpvYmp0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODQzNTYyNDcsImV4cCI6MjA5OTkzMjI0N30.icKG7vYDqYTEWjsPiz_423qzqkwaN0ffuCv6DF2yIaQ";

export const isCloudConfigured = Boolean(supabaseUrl && supabaseAnonKey);

export const supabase: SupabaseClient = createClient(
  supabaseUrl,
  supabaseAnonKey,
  {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  },
);

export const AUTH_EMAIL_DOMAIN = "kulucka.crm";

export const toAuthEmail = (username: string) =>
  `${username.trim().toLocaleLowerCase("tr-TR")}@${AUTH_EMAIL_DOMAIN}`;

export const HQ_BRANCH_ID = "00000000-0000-4000-8000-000000000001";
