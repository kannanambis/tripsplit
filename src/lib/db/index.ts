import { createLocalRepo } from './local'
import { createSupabaseRepo, hasSupabase } from './supabase'

/** Live Supabase when both env vars are set at build time, otherwise Local Demo Mode. */
export const repo = hasSupabase ? createSupabaseRepo() : createLocalRepo()
export { hasSupabase }
export type { Repo } from './types'
