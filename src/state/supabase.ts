import { createClient, type SupabaseClient } from '@supabase/supabase-js'

/* The connection to Supabase, when it is set up (see .env.example); null otherwise, and the
   plan then stays in this browser. */

const env = import.meta.env
/* Vercel's Supabase integration names its variables NEXT_PUBLIC_SUPABASE_*; set by hand
   they are VITE_SUPABASE_*. Both are public by design: the key is the publishable (anon)
   key, and the tables' row level security decides what whoever is signed in may do. */
const SUPABASE_URL: string | undefined = env.VITE_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const SUPABASE_KEY: string | undefined =
  env.VITE_SUPABASE_PUBLISHABLE_KEY ||
  env.VITE_SUPABASE_ANON_KEY ||
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  env.NEXT_PUBLIC_SUPABASE_ANON_KEY

export const supabase: SupabaseClient | null =
  SUPABASE_URL && SUPABASE_KEY
    ? createClient(SUPABASE_URL, SUPABASE_KEY, {
        // Whoever signed in stays signed in, in this browser.
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
      })
    : null
