import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import type { CoinWallet, InventoryItem, Invite, Item, Mission, MissionReflection, Pet, Profile, Report, Season, SessionDateRequest } from './types'

export interface CheckIn { id: string; client_id: string; season_id: string | null; day: string; mood: number; emotion_tags: string[]; note: string | null }
export interface MissionLog extends MissionReflection { id: string; client_id: string; season_id: string | null; mission_id: string; day: string }
export interface Tables {
  profiles: Profile
  pets: Pet
  seasons: Season
  session_date_requests: SessionDateRequest
  check_ins: CheckIn
  mission_logs: MissionLog
  missions: Mission
  items: Item
  inventory: InventoryItem
  coin_wallets: CoinWallet
  reports: Report
  assignments: { client_id: string; counselor_id: string }
  invites: Pick<Invite, 'code' | 'counselor_id' | 'created_at' | 'invitee_name' | 'reserved_user_id' | 'redeemed_at' | 'counselor_hidden_at'>
}
export interface Result<T> { data: T; error: { message: string } | null }
export interface AuthFailure { message: string; code?: string; status?: number; name?: string }
export interface Query<T> extends PromiseLike<Result<T[]>> {
  select(columns: string): Query<T>
  eq(column: string, value: unknown): Query<T>
  is(column: string, value: null): Query<T>
  in(column: string, values: string[]): Query<T>
  order(column: string, options?: { ascending?: boolean }): Query<T>
  update(values: Partial<T>): Query<T>
  maybeSingle(): Promise<Result<T | null>>
  single(): Promise<Result<T | null>>
}
export interface AppClient {
  from<K extends keyof Tables>(table: K): Query<Tables[K]>
  rpc(name: string, args?: Record<string, unknown>): Promise<Result<unknown>>
  auth: {
    getSession(): Promise<{ data: { session: Session | null } }>
    getUser(): Promise<{ data: { user: User | null } }>
    onAuthStateChange(callback: (event: AuthChangeEvent, session: Session | null) => void): { data: { subscription: { unsubscribe(): void } } }
    signInWithPassword(credentials: {email: string; password: string}): Promise<{error: AuthFailure | null}>
    signUp(credentials: {email: string; password: string; options?: {data: {invite_code: string; invite_name: string; invite_phone: string}}}): Promise<{error: AuthFailure | null}>
    signOut(): Promise<{error: AuthFailure | null}>
    updateUser(attributes: {password: string}): Promise<{error: AuthFailure | null}>
    resetPasswordForEmail(email: string, options?: {redirectTo?: string}): Promise<{error: AuthFailure | null}>
  }
}
