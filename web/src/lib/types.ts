// DB 테이블과 맞춘 타입. 테이블을 바꾸면 여기도 같이 바꾼다.
// (나중에 `npx supabase gen types typescript` 로 자동 생성해도 된다)

export type Role = 'client' | 'counselor'
export type PetStage = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10

export interface DemoCompletion {
  completion_id: string
  created_at: string
}

export interface Invite {
  code: string
  counselor_id: string
  created_at: string
  redeemed_by: string | null
  redeemed_at: string | null
  reserved_user_id: string | null
  counselor_hidden_at: string | null
  invitee_name: string | null
  invitee_phone: string | null
}

export interface Profile {
  id: string
  org_id: string | null
  role: Role
  nickname: string
}

export interface Pet {
  client_id: string
  species: string
  name: string
  xp: number
  stage: PetStage
}

export interface Season {
  id: string
  client_id: string
  start_date: string
  next_session_date: string | null
  status: 'active' | 'closed'
  assigned_mission: string | null
  counselor_note: string | null
}

export interface SessionDateRequest {
  id: string
  season_id: string
  client_id: string
  original_date: string | null
  requested_date: string
  status: 'pending' | 'approved' | 'rejected' | 'cancelled' | 'expired'
  created_at: string
  reviewed_at: string | null
  reviewed_by: string | null
}

export interface Mission {
  id: string
  kind: 'basic' | 'weekly' | 'assigned'
  title: string
  description: string
  xp: number
  item_id: string | null
  coins: number
  sort: number
}

export interface Item {
  id: string
  name: string
  slot: string
  image: string
  price: number
  wear_slot?: 'eyes' | 'hat' | 'body' | 'lower' | null
}

export interface InventoryItem {
  client_id: string
  item_id: string
  placed?: boolean
  equipped?: boolean
  placement?: RoomPlacement | null
}

export interface RoomPlacement {
  surface: 'floor' | 'left' | 'back'
  x: number
  y: number
  z: number
  rotation: number
}

export interface PetState {
  gained_xp: number
  xp: number
  stage: PetStage
  new_item: string | null
  gained_coins?: number
  balance?: number
}

export interface CoinWallet { client_id: string; balance: number }
export interface MissionReflection { note?: string | null; elapsed_seconds?: number | null }
export interface PurchaseState { balance: number; item_id: string }

export interface ReportStats {
  source_stale?: boolean
  period: { start: string; end: string | null }
  days_in_season: number | null
  days_recorded: number
  mood_by_day: { day: string; mood: number }[]
  top_emotions: { tag: string; count: number }[]
  missions: { title: string; count: number }[]
  themes?: string[]
}

export interface Report {
  id: string
  season_id: string
  client_id: string
  stats: ReportStats
  summary: string | null
  safety_flag: boolean
  client_note: string | null
  hidden_fields: string[]
  shared_at: string | null
}
