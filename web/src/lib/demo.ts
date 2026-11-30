// 로컬 시연 전용 어댑터. 실제 서비스의 권한/보상은 기존 Supabase 함수가 담당한다.
import type { AuthChangeEvent, Session, User } from '@supabase/supabase-js'
import { copy, demoItems, demoMissions } from '../copy'
import { hasCrisisSignal } from './safety'
import { BREATHING_SECONDS, missionCompleted } from './mission-period'
import { daysUntil, todayKST } from './calendar'
import { normalizeInviteName, normalizeInvitePhone, validInviteIdentity } from './invite-identity'
import { validPlacement } from './room-placement'
import { stageFor } from './pet-growth'
import type { AppClient, CheckIn, MissionLog, Query, Result, Tables } from './client'
import type { Pet, PetState, Profile, Report, Role, Season, SessionDateRequest } from './types'

export const DEMO_STORAGE_KEY = 'maumpet.local-demo.v1'
const CLIENT = 'local-demo-client'
const COUNSELOR = 'local-demo-counselor'
type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>
interface Ledger { day: string; source: string; amount: number; capped: boolean }
interface State {
  version: 1; role: Role; pet: Pet; seasons: Season[]; checks: CheckIn[]
  logs: MissionLog[]; inventory: Tables['inventory'][]; ledger: Ledger[]; reports: Report[]
  entry?: { signedIn: boolean; onboarded: boolean; nickname: string; inviteCode?: string }
  invites?: { code: string; name: string; phone: string; reserved?: boolean; createdAt?: string; redeemedAt?: string; counselorHiddenAt?: string }[]
  lastInviteNumber?: number
  coins?: number
  guestCoinsGranted?: boolean
  wardrobeVersion?: number
  sessionDateRequests?: SessionDateRequest[]
}
const ok = <T>(data: T): Result<T> => ({data, error: null})
const failure = (error: unknown) => ({message: error instanceof Error ? error.message : copy.demo.invalidInput})
const shiftDay = (day: string, offset: number) => new Date(Date.parse(day+'T00:00:00Z') + offset*86400000).toISOString().slice(0,10)
const id = () => `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`
const profile = (role: Role): Profile => ({id: role === 'client' ? CLIENT : COUNSELOR, org_id:null, role, nickname:role === 'client' ? copy.demo.nickname : copy.demo.counselorName})
const active = (state: State) => state.seasons.find(s=>s.status==='active') ?? null

function award(state: State, day: string, amount: number, source: string, capped: boolean) {
  const used = state.ledger.filter(l=>l.day===day && l.capped).reduce((n,l)=>n+l.amount,0)
  const gain = capped ? Math.max(0,Math.min(amount,20-used)) : amount
  state.ledger.push({day,source,amount:gain,capped})
  state.pet.xp += gain
  state.pet.stage = stageFor(state.pet.xp)
  return gain
}
function checkIn(state: State, day: string, mood: number, tags: string[], note: string): PetState {
  if (!Number.isInteger(mood) || mood<1 || mood>5 || tags.length>3 || tags.some(t=>!copy.emotionTags.includes(t)) || note.length>200) throw new Error(copy.demo.invalidInput)
  const existing = state.checks.find(c=>c.day===day)
  const check: CheckIn = {id:existing?.id ?? id(), client_id:CLIENT, season_id:existing?.season_id ?? active(state)?.id ?? null,day,mood,emotion_tags:tags,note:note.trim()||null}
  state.checks = [...state.checks.filter(c=>c.day!==day),check]
  const gain = state.ledger.some(l=>l.day===day && l.source==='check_in') ? 0 : award(state,day,10,'check_in',true)
  return {xp:state.pet.xp,stage:state.pet.stage,gained_xp:gain,new_item:null}
}
function mission(state: State, day: string, missionId: string): PetState {
  const m = demoMissions.find(m=>m.id===missionId)
  if (!m) throw new Error(copy.demo.invalidInput)
  const season = active(state)
  if (m.kind==='assigned' && !season?.assigned_mission) throw new Error(copy.demo.invalidInput)
  const done = missionCompleted(m,state.logs,day,season?.id??null)
  // 재클릭은 완료 횟수와 보상을 중복시키지 않는다.
  if (done) return {xp:state.pet.xp,stage:state.pet.stage,gained_xp:0,new_item:null,gained_coins:0,balance:state.coins??0}
  state.logs.push({id:id(),client_id:CLIENT,season_id:season?.id ?? null,mission_id:m.id,day})
  const gain = award(state,day,m.xp,`mission:${m.id}`,m.kind==='basic')
  state.coins = (state.coins??0) + m.coins
  return {xp:state.pet.xp,stage:state.pet.stage,gained_xp:gain,new_item:null,gained_coins:m.coins,balance:state.coins}
}
function seed(sample: boolean, day: string): State {
  const state: State = {version:1,role:'client',pet:{client_id:CLIENT,species:'sprout',name:copy.demo.petName,xp:0,stage:1},seasons:[{id:id(),client_id:CLIENT,start_date:sample?shiftDay(day,-21):day,next_session_date:shiftDay(day,sample?1:21),status:'active',assigned_mission:copy.demo.assignedMission,counselor_note:null}],checks:[],logs:[],inventory:[],ledger:[],reports:[]}
  if(sample){
    const moods=[3,2,4,3,2,1,3,4,2,3,5,4,3,2,4,3,2,5,3,4,2]
    const sampleTags = copy.demo.sampleEmotionTags
    for(let i=0;i<21;i++){
      if([4,10,16].includes(i))continue
      const d=shiftDay(day,i-21), mood=moods[i]
      const tags = mood <= 2 ? sampleTags.low : mood === 3 ? sampleTags.middle : sampleTags.high
      checkIn(state,d,mood,tags,copy.demo.note)
      mission(state,d,['journal','walk','breath'][i%3])
      if(i%2===0)mission(state,d,['journal','walk','breath'][(i+1)%3])
      if([5,12,19].includes(i))for(const m of ['gratitude','praise','reach_out'])mission(state,d,m)
      if(i===20)mission(state,d,'assigned')
    }
  }
  if(sample)state.inventory=demoItems.map(item=>({client_id:CLIENT,item_id:item.id,placed:false}))
  state.wardrobeVersion=1
  return state
}
function buildReport(state: State, seasonId: string): Report {
  const season=state.seasons.find(s=>s.id===seasonId)
  if(!season)throw new Error(copy.demo.invalidInput)
  const checks=state.checks.filter(c=>c.season_id===season.id).sort((a,b)=>a.day.localeCompare(b.day))
  const tags = new Map<string,number>(), counts=new Map<string,number>()
  for(const c of checks)for(const t of c.emotion_tags)tags.set(t,(tags.get(t)??0)+1)
  for(const log of state.logs.filter(l=>l.season_id===season.id))counts.set(log.mission_id,(counts.get(log.mission_id)??0)+1)
  return {id:state.reports.find(r=>r.season_id===season.id)?.id ?? id(),season_id:season.id,client_id:CLIENT,summary:null,client_note:null,hidden_fields:[],shared_at:null,safety_flag:checks.some(c=>hasCrisisSignal(c.note ?? '')),stats:{period:{start:season.start_date,end:season.next_session_date},days_in_season:season.next_session_date?Math.round((Date.parse(season.next_session_date)-Date.parse(season.start_date))/86400000):null,days_recorded:checks.length,mood_by_day:checks.map(c=>({day:c.day,mood:c.mood})),top_emotions:[...tags].sort((a,b)=>b[1]-a[1]).slice(0,3).map(([tag,count])=>({tag,count})),missions:[...counts].map(([key,count])=>({title:demoMissions.find(m=>m.id===key)?.title ?? key,count}))}}
}
class LocalQuery<T extends object> implements Query<T> {
  private filters: ((row:T)=>boolean)[]=[]
  private changes: Partial<T> | null=null
  private sort: { column: string; ascending: boolean } | null=null
  private getRows: ()=>T[]
  private persist: (rows:T[],values:Partial<T>)=>void
  constructor(getRows:()=>T[],persist:(rows:T[],values:Partial<T>)=>void){this.getRows=getRows;this.persist=persist}
  select(_columns:string){return this}
  eq(column:string,value:unknown){this.filters.push(row=>(row as Record<string,unknown>)[column]===value);return this}
  is(column:string,value:null){return this.eq(column,value)}
  in(column:string,values:string[]){this.filters.push(row=>values.includes(String((row as Record<string,unknown>)[column])));return this}
  order(column:string, { ascending = true } = {}){this.sort={column,ascending};return this}
  update(values:Partial<T>){this.changes=values;return this}
  private async execute():Promise<Result<T[]>>{
    try{
      const rows=this.getRows().filter(row=>this.filters.every(f=>f(row)))
      if(this.sort){
        const {column,ascending}=this.sort
        rows.sort((a,b)=>{
          const first=String((a as Record<string,unknown>)[column])
          const second=String((b as Record<string,unknown>)[column])
          return (ascending ? first : second).localeCompare(ascending ? second : first,undefined,{numeric:true})
        })
      }
      if(this.changes)this.persist(rows,this.changes)
      return ok(structuredClone(rows))
    }catch(error){return {data:[],error:failure(error)}}
  }
  async maybeSingle(){const r=await this.execute();return {data:r.data[0] ?? null,error:r.error}}
  single(){return this.maybeSingle()}
  then<TResult1=Result<T[]>,TResult2=never>(onfulfilled?:((value:Result<T[]>)=>TResult1|PromiseLike<TResult1>)|null,onrejected?:((reason:unknown)=>TResult2|PromiseLike<TResult2>)|null):Promise<TResult1|TResult2>{return this.execute().then(onfulfilled,onrejected)}
}
export interface DemoClient extends AppClient {
  reset(sample: boolean): void
  switchRole(role: Role): void
  currentRole(): Role
  practiceCompleted(): boolean
}

interface DemoOptions {
  guest?: boolean
  onPracticeCompleted?: () => void
}

const practiceCompleted = (state: State) => state.checks.length > 0 && state.logs.length > 0
const guestStartingCoins = demoItems.reduce((total, item) => total + item.price, 0)

export function createDemoClient(storage: Storage, clock:()=>Date=()=>new Date(), options: DemoOptions = {}): DemoClient {
  const listeners=new Set<(event:AuthChangeEvent,session:Session|null)=>void>()
  const today=()=>todayKST(clock())
  const signedIn = (state: State) => options.guest || Boolean(state.entry?.signedIn)
  function grantGuestCoins(state: State) {
    if (!options.guest || state.guestCoinsGranted) return false
    state.coins = (state.coins ?? 0) + guestStartingCoins
    state.guestCoinsGranted = true
    return true
  }
  function initialState(sample: boolean) {
    const state = seed(sample, today())
    grantGuestCoins(state)
    return state
  }
  function read():State {
    const raw=storage.getItem(DEMO_STORAGE_KEY)
    if(!raw)return initialState(false)
    const parsed: unknown=JSON.parse(raw)
    if(!parsed || typeof parsed!=='object' || !('version' in parsed) || parsed.version!==1 || !('pet' in parsed) || !('seasons' in parsed) || !Array.isArray(parsed.seasons))throw new Error(copy.demo.invalidData)
    const state = parsed as State
    const coinsGranted = grantGuestCoins(state)
    const nextStage=stageFor(state.pet.xp), stageChanged=state.pet.stage!==nextStage
    state.pet.stage=nextStage
    // 기존 운동화 보유권을 선글라스로 이어받되, 바닥 배치는 해제한다.
    for (const row of state.inventory) if (demoItems.find(item=>item.id===row.item_id)?.slot==='accessory') { row.placed=false; row.placement=null }
    if(state.wardrobeVersion!==1) {
      for(const row of state.inventory) if(row.item_id!=='sneakers')row.equipped=false
      state.wardrobeVersion=1;write(state)
    } else if(stageChanged || coinsGranted)write(state)
    return state
  }
  function write(state:State){try{storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(state))}catch{throw new Error(copy.demo.storageError)}}
  // 첫 실행 때 고정된 시즌 ID를 저장하여 화면 간 조회가 동일한 상태를 사용한다.
  try {
    if(!storage.getItem(DEMO_STORAGE_KEY))write(initialState(false))
  } catch { /* SessionProvider에서 저장 오류를 표시하고 초기화 버튼을 남긴다. */ }
  function user():User {const p=profile(read().role);return {id:p.id,app_metadata:{},user_metadata:{},aud:'local-demo',created_at:clock().toISOString()}}
  function session():Session{return {access_token:'local-demo-not-a-real-token',refresh_token:'',token_type:'bearer',expires_in:86400,user:user()}}
  function currentSession(){return signedIn(read()) ? session() : null}
  function invitations(s: State): NonNullable<State['invites']> {
    return s.invites ?? [{code:'DEMO01',name:copy.demo.inviteName,phone:copy.demo.invitePhone}]
  }
  function matchingInvite(s: State, code: string, name: string, phone: string) {
    return invitations(s).find(i=>!i.reserved && i.code===code.trim().toUpperCase() && i.name===normalizeInviteName(name) && i.phone===normalizeInvitePhone(phone))
  }
  function notify(){const s=currentSession();for(const fn of listeners)fn(s ? 'SIGNED_IN' : 'SIGNED_OUT',s)}
  function rows<K extends keyof Tables>(table:K):Tables[K][] {
    const s=read(), p=profile(s.role)
    if(s.role==='client' && s.entry?.nickname)p.nickname=s.entry.nickname
    const issuedInvites = s.role === 'counselor' && s.entry?.signedIn
      ? invitations(s).filter(invite => invite.code !== 'DEMO01').reverse().map(invite => ({
        code: invite.code,
        counselor_id: COUNSELOR,
        created_at: invite.createdAt ?? '',
        invitee_name: invite.name,
        reserved_user_id: invite.reserved ? CLIENT : null,
        redeemed_at: invite.redeemedAt ?? null,
        counselor_hidden_at: invite.counselorHiddenAt ?? null,
      }))
      : []
    const tables: {[K in keyof Tables]:Tables[K][]}={profiles:[p,...(s.role==='counselor'?[profile('client')]:[])],pets:s.role==='client'?[s.pet]:[],seasons:s.seasons,session_date_requests:s.sessionDateRequests??[],check_ins:s.role==='client'?s.checks:[],mission_logs:s.role==='client'?s.logs:[],missions:demoMissions,items:demoItems,inventory:s.role==='client'?s.inventory:[],coin_wallets:s.role==='client'?[{client_id:CLIENT,balance:s.coins??0}]:[],reports:s.role==='client'?s.reports:[],assignments:[{client_id:CLIENT,counselor_id:COUNSELOR}],invites:issuedInvites}
    if(table==='profiles' && !options.guest && !s.entry?.onboarded)return []
    return tables[table]
  }
  const client: DemoClient = {
    from<K extends keyof Tables>(table:K){return new LocalQuery<Tables[K]>(()=>rows(table),(selected,values)=>{
      const state=read()
      if(table!=='seasons' || state.role!=='counselor')throw new Error(copy.demo.unsupported)
      const selectedIds=selected.map(row=>(row as unknown as Season).id)
      const fields=values as Partial<Season>
      for(const season of state.seasons.filter(s=>selectedIds.includes(s.id))){
        if('assigned_mission' in fields)season.assigned_mission=fields.assigned_mission ?? null
        if('counselor_note' in fields)season.counselor_note=fields.counselor_note ?? null
      }
      write(state)
    })},
    async rpc(name,args={}){
      try{
        const state=read();let result:unknown=null
        const wasCompleted = options.onPracticeCompleted && practiceCompleted(state)
        if(state.role!=='client' && !['get_counselor_reports','start_season','reschedule_season','review_session_date_request','create_invite','delete_unused_invite','delete_issued_invite','hide_pending_invite'].includes(name))throw new Error(copy.demo.unsupported)
        switch(name){
          case 'get_counselor_reports': {
            if (state.role !== 'counselor' || !state.entry?.signedIn) throw new Error(copy.demo.unsupported)
            result = state.reports.filter(r => r.shared_at).map(r => {
              const report = structuredClone(r)
              report.safety_flag = false
              if (r.hidden_fields.includes('mood')) report.stats.mood_by_day = []
              if (r.hidden_fields.includes('emotions')) report.stats.top_emotions = []
              if (r.hidden_fields.includes('missions')) report.stats.missions = []
              if (r.hidden_fields.includes('summary')) { report.summary = null; delete report.stats.themes }
              return report
            })
            break
          }
          case 'set_pet_accessory': {
            const item=demoItems.find(row=>row.id===args.p_item)
            const owned=state.inventory.find(row=>row.item_id===args.p_item)
            if(!item || item.slot!=='accessory' || !owned || typeof args.p_equipped!=='boolean')throw new Error(copy.shop.equipError)
            if(args.p_equipped)for(const row of state.inventory) {
              if(demoItems.find(other=>other.id===row.item_id)?.wear_slot===item.wear_slot)row.equipped=false
            }
            owned.equipped=args.p_equipped;owned.placed=false;owned.placement=null;break
          }
          case 'purchase_item': {
            const item=demoItems.find(row=>row.id===args.p_item)
            if(!item)throw new Error(copy.shop.unavailable)
            if(state.inventory.some(row=>row.item_id===item.id))throw new Error(copy.shop.alreadyOwned)
            if((state.coins??0)<item.price)throw new Error(copy.shop.insufficient)
            state.coins=(state.coins??0)-item.price
            state.inventory.push({client_id:CLIENT,item_id:item.id,placed:false})
            result={balance:state.coins,item_id:item.id};break
          }
          case 'set_room_placement': {
            const row=state.inventory.find(entry=>entry.item_id===args.p_item)
            const item=demoItems.find(entry=>entry.id===args.p_item)
            if(!row || !item || !validPlacement(item,args.p_placement))throw new Error(copy.habitat.invalidPosition)
            row.placed=true;row.placement={...args.p_placement};break
          }
          case 'set_room_item': {
            const item=state.inventory.find(row=>row.item_id===args.p_item)
            if(!item || demoItems.find(row=>row.id===args.p_item)?.slot==='accessory' || typeof args.p_placed!=='boolean')throw new Error(copy.habitat.notOwned)
            item.placed=args.p_placed;break
          }
          case 'validate_invite': return ok(Boolean(matchingInvite(state,String(args.p_code??''),String(args.p_name??''),String(args.p_phone??''))))
          case 'onboard': {
            const nickname=String(args.p_nickname??'').trim(), petName=String(args.p_pet_name??'').trim()
            if(!state.entry?.signedIn || !nickname || nickname.length>20 || !petName || petName.length>12 || args.p_sensitive_consent!==true)throw new Error(copy.demo.invalidInput)
            if(!state.entry.onboarded && !state.entry.inviteCode)throw new Error(copy.auth.inviteRequired)
            const invite = state.invites?.find(row => row.code === state.entry?.inviteCode && row.reserved)
            if (invite) invite.redeemedAt ??= clock().toISOString()
            state.entry={...state.entry,signedIn:true,onboarded:true,nickname};state.pet.name=petName;break
          }
          case 'redeem_invite':
            if(String(args.p_code).toUpperCase()!=='DEMO01')throw new Error(copy.demo.inviteError)
            break
          case 'submit_check_in': result=checkIn(state,today(),Number(args.p_mood),Array.isArray(args.p_tags)?args.p_tags.map(String):[],String(args.p_note??''));break
          case 'complete_mission':result=mission(state,today(),String(args.p_mission_id));break
          case 'complete_mission_with_note': {
            const input = String(args.p_note ?? '')
            const note = input.trim()
            const elapsed = args.p_elapsed_seconds ?? null
            if (input.length > 500 || (elapsed !== null && (typeof elapsed !== 'number' || !Number.isInteger(elapsed) || elapsed < 0 || elapsed > 86400))) throw new Error(copy.demo.invalidInput)
            if (args.p_mission_id === 'breath' && (typeof elapsed !== 'number' || elapsed < BREATHING_SECONDS)) throw new Error(copy.demo.invalidInput)
            const reward = mission(state, today(), String(args.p_mission_id))
            if (reward.gained_coins) {
              const log = state.logs[state.logs.length - 1]
              log.note = note || null; log.elapsed_seconds = elapsed as number | null
            }
            result = reward; break
          }
          case 'start_season':{
            const date=String(args.p_next_session)
            const days=daysUntil(date,clock())
            if(args.p_client!==CLIENT || days===null || days<0)throw new Error(copy.demo.invalidInput)
            if(state.role!=='counselor' && state.seasons.length)throw new Error(copy.demo.unsupported)
            for(const request of state.sessionDateRequests??[])if(request.status==='pending'){request.status='expired';request.reviewed_at=clock().toISOString()}
            for(const s of state.seasons)s.status='closed'
            const season:Season={id:id(),client_id:CLIENT,start_date:today(),next_session_date:date,status:'active',assigned_mission:null,counselor_note:null}
            state.seasons.push(season);result=season.id;break
          }
          case 'reschedule_season': {
            if (state.role !== 'counselor') throw new Error(copy.demo.unsupported)
            const date = String(args.p_next_session)
            const days = daysUntil(date, clock())
            if (days === null || days < 0) throw new Error(copy.demo.invalidInput)
            const season = active(state)
            if (!state.entry?.signedIn || !season || season.id !== args.p_season) return ok(false)
            season.next_session_date = date
            for (const request of state.sessionDateRequests ?? []) if (request.season_id === season.id && request.status === 'pending') { request.status = 'expired'; request.reviewed_at = clock().toISOString() }
            result = true
            break
          }
          case 'request_session_date': {
            const season = active(state), date = String(args.p_next_session), days = daysUntil(date, clock())
            if (state.role !== 'client' || !signedIn(state) || !season || season.id !== args.p_season) throw new Error(copy.demo.unsupported)
            if (days === null || days < 0 || date === season.next_session_date) throw new Error(copy.demo.invalidInput)
            const requests = state.sessionDateRequests ??= []
            const pending = requests.find(r => r.season_id === season.id && r.status === 'pending')
            if (pending) {
              if (pending.requested_date !== date) throw new Error(copy.demo.invalidInput)
              return ok(pending.id)
            }
            const request: SessionDateRequest = { id: id(), season_id: season.id, client_id: CLIENT, original_date: season.next_session_date, requested_date: date, status: 'pending', created_at: clock().toISOString(), reviewed_at: null, reviewed_by: null }
            requests.unshift(request); result = request.id; break
          }
          case 'cancel_session_date_request': {
            if (state.role !== 'client' || !signedIn(state)) throw new Error(copy.demo.unsupported)
            const request = state.sessionDateRequests?.find(r => r.id === args.p_request && r.status === 'pending')
            if (!request) return ok(false)
            request.status = 'cancelled'; request.reviewed_at = clock().toISOString(); request.reviewed_by = CLIENT
            result = true; break
          }
          case 'review_session_date_request': {
            if (state.role !== 'counselor' || !state.entry?.signedIn) throw new Error(copy.demo.unsupported)
            const request = state.sessionDateRequests?.find(r => r.id === args.p_request && r.status === 'pending')
            if (!request || typeof args.p_approve !== 'boolean') return ok(false)
            const season = active(state)
            if (!season || season.id !== request.season_id || season.next_session_date !== request.original_date || (args.p_approve && request.requested_date < today())) {
              request.status = 'expired'; result = false
            } else {
              request.status = args.p_approve ? 'approved' : 'rejected'; result = true
              if (args.p_approve) {
                season.next_session_date = request.requested_date
                for (const report of state.reports.filter(r => r.season_id === season.id)) report.stats.source_stale = true
              }
            }
            request.reviewed_at = clock().toISOString(); request.reviewed_by = COUNSELOR
            break
          }
          case 'draft_report':{
            const report=buildReport(state,String(args.p_season))
            const previous = state.reports.find(r => r.season_id === report.season_id)
            report.stats.source_stale = false
            if (previous) { report.hidden_fields = previous.hidden_fields; report.client_note = previous.client_note }
            state.reports=[...state.reports.filter(r=>r.season_id!==report.season_id),report];result=report;break
          }
          case 'review_report':{
            const report=state.reports.find(r=>r.id===args.p_report)
            if(!report || String(args.p_note??'').length>500)throw new Error(copy.demo.invalidInput)
            if (args.p_share && report.stats.source_stale) throw new Error(copy.report.staleShare)
            report.hidden_fields=Array.isArray(args.p_hidden)?args.p_hidden.map(String).filter(k=>['mood','emotions','missions','summary'].includes(k)):[]
            report.client_note=String(args.p_note??'').trim()||null
            report.shared_at=args.p_share?(report.shared_at??clock().toISOString()):null
            break
          }
          case 'create_invite': {
            if(state.role!=='counselor' || !state.entry?.signedIn)throw new Error(copy.demo.unsupported)
            const name=normalizeInviteName(String(args.p_name??'')),phone=normalizeInvitePhone(String(args.p_phone??''))
            if(!validInviteIdentity(name,phone))throw new Error(copy.counselorInvite.invalid)
            state.invites=invitations(state)
            state.lastInviteNumber = (state.lastInviteNumber ?? state.invites.length) + 1
            const code='D'+state.lastInviteNumber.toString(36).toUpperCase().padStart(5,'0')
            state.invites.push({code,name,phone,createdAt:clock().toISOString()});result=code;break
          }
          case 'delete_unused_invite':
          case 'delete_issued_invite': {
            if (state.role !== 'counselor' || !state.entry?.signedIn) return ok(false)
            const code = String(args.p_code ?? '').trim().toUpperCase()
            const invites = invitations(state)
            const invite = invites.find(row => row.code === code)
            if (code === 'DEMO01' || !invite) return ok(false)
            if (name === 'delete_unused_invite' ? invite.reserved || invite.redeemedAt : invite.reserved && !invite.redeemedAt) return ok(false)
            state.lastInviteNumber ??= invites.length
            state.invites = invites.filter(row => row.code !== code)
            result = true
            break
          }
          case 'hide_pending_invite': {
            if (state.role !== 'counselor' || !state.entry?.signedIn) return ok(false)
            const code = String(args.p_code ?? '').trim().toUpperCase()
            const invite = state.invites?.find(row => row.code === code)
            if (!invite?.reserved || invite.redeemedAt) return ok(false)
            invite.counselorHiddenAt ??= clock().toISOString()
            result = true
            break
          }
          default:throw new Error(copy.demo.unsupported)
        }
        const practice = ['submit_check_in', 'complete_mission', 'complete_mission_with_note'].includes(name)
        if (practice || name === 'reschedule_season') {
          const season = active(state)
          for (const report of state.reports.filter(r => r.season_id === season?.id)) report.stats.source_stale = true
        }
        write(state)
        if (practice && options.onPracticeCompleted && !wasCompleted && practiceCompleted(state)) queueMicrotask(options.onPracticeCompleted)
        return ok(result)
      }catch(error){return {data:null,error:failure(error)}}
    },
    auth:{
      getSession:async()=>({data:{session:currentSession()}}),getUser:async()=>({data:{user:currentSession()?.user??null}}),
      onAuthStateChange(callback){listeners.add(callback);return {data:{subscription:{unsubscribe(){listeners.delete(callback)}}}}},
      async signInWithPassword(){
        try{const s=read();if(!s.entry?.onboarded)return {error:{message:copy.demo.signupFirst}};s.role='client';s.entry.signedIn=true;write(s);notify();return {error:null}}
        catch(error){return {error:failure(error)}}
      },
      async signUp(credentials){
        try{
          const data=credentials.options?.data,s=read()
          const invited=matchingInvite(s,data?.invite_code??'',data?.invite_name??'',data?.invite_phone??'')
          if(!invited)return {error:{message:copy.auth.inviteInvalid}}
          // 고정 예시 외에는 1인 1코드. 이름·전화번호를 세션에 복사하지 않는다.
          if(invited.code!=='DEMO01'){s.invites=invitations(s);invited.reserved=true}
          s.role='client';s.entry={signedIn:true,onboarded:false,nickname:s.entry?.nickname??'',inviteCode:invited.code}
          write(s);notify();return {error:null}
        }
        catch(error){return {error:failure(error)}}
      },
      async signOut(){
        try{const s=read();if(s.entry)s.entry.signedIn=false;s.role='client';write(s);notify();return {error:null}}
        catch(error){return {error:failure(error)}}
      },
      async updateUser(){return {error:{message:copy.demo.unsupported}}},
      async resetPasswordForEmail(){return {error:{message:copy.demo.unsupported}}},
    },
    reset(sample){const s=initialState(sample);if(sample)s.entry={signedIn:true,onboarded:true,nickname:copy.demo.nickname};write(s);notify()},
    switchRole(role){const s=read();s.role=role;write(s);notify()},currentRole(){return read().role},
    practiceCompleted: () => practiceCompleted(read()),
  }
  return client
}
