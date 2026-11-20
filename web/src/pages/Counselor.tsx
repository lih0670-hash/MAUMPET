import { useCallback, useEffect, useState } from 'react'
import ReportView from '../components/ReportView'
import { supabase } from '../lib/supabase'
import { useSession } from '../lib/session'
import type { Tables } from '../lib/client'
import type { Profile, Report, Season } from '../lib/types'
import { copy } from '../copy'
import { normalizeInviteName, normalizeInvitePhone, validInviteIdentity } from '../lib/invite-identity'

interface Row {
  client: Profile
  season: Season | null
  report: Report | null
}

// 상담사 화면: 초대코드, 담당 내담자 목록, 다음 상담일·지정 미션, 공유된 리포트
export default function Counselor() {
  const counselorId = useSession().profile?.id
  const [rows, setRows] = useState<Row[]>([])
  const [code, setCode] = useState<string | null>(null)
  const [open, setOpen] = useState<string | null>(null)
  const [inviteName, setInviteName] = useState('')
  const [invitePhone, setInvitePhone] = useState('')
  const [inviteBusy, setInviteBusy] = useState(false)
  const [inviteError, setInviteError] = useState<string | null>(null)
  const [issuedInvites, setIssuedInvites] = useState<Tables['invites'][] | null>(null)
  const [inviteListFailed, setInviteListFailed] = useState(false)
  const [inviteRefresh, setInviteRefresh] = useState(0)
  const [confirmRemoval, setConfirmRemoval] = useState<{ code: string; hide: boolean } | null>(null)
  const [removingCode, setRemovingCode] = useState<string | null>(null)
  const [removalNotice, setRemovalNotice] = useState<{ text: string; error: boolean } | null>(null)

  const load = useCallback(async () => {
    const { data: me } = await supabase.auth.getUser()
    const { data: asg } = await supabase.from('assignments').select('client_id').eq('counselor_id', me.user?.id ?? '')
    const ids = (asg ?? []).map((a) => a.client_id as string)
    if (!ids.length) return setRows([])
    const [profiles, seasons, reports] = await Promise.all([
      supabase.from('profiles').select('*').in('id', ids),
      supabase.from('seasons').select('*').in('client_id', ids).eq('status', 'active'),
      supabase.from('reports').select('*').in('client_id', ids), // RLS: 공유된 것만 온다
    ])
    setRows(
      ((profiles.data as Profile[]) ?? []).map((client) => {
        const season = ((seasons.data as Season[]) ?? []).find((s) => s.client_id === client.id) ?? null
        const report = ((reports.data as Report[]) ?? []).find((r) => r.season_id === season?.id) ?? null
        return { client, season, report }
      }),
    )
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!counselorId) return
    let current = true
    async function loadInvites() {
      try {
        const { data, error } = await supabase.from('invites')
          .select('code, invitee_name, created_at, reserved_user_id, redeemed_at')
          .eq('counselor_id', counselorId)
          .is('counselor_hidden_at', null)
          .order('created_at', { ascending: false })
        if (error) throw error
        if (current) {
          setIssuedInvites(data ?? [])
          setInviteListFailed(false)
        }
      } catch {
        if (current) setInviteListFailed(true)
      }
    }
    void loadInvites()
    return () => { current = false }
  }, [counselorId, inviteRefresh])

  async function newInvite() {
    if (inviteBusy || removingCode) return
    if (!validInviteIdentity(inviteName, invitePhone)) return setInviteError(copy.counselorInvite.invalid)
    setInviteBusy(true); setInviteError(null)
    try {
      const { data, error } = await supabase.rpc('create_invite', {
        p_name: normalizeInviteName(inviteName), p_phone: normalizeInvitePhone(invitePhone),
      })
      if (error) return setInviteError(error.message)
      setCode(data as string)
      setConfirmRemoval(null)
      setRemovalNotice(null)
      setInviteRefresh(previous => previous + 1)
    } catch { setInviteError(copy.auth.failure) }
    finally { setInviteBusy(false) }
  }

  async function removeInvite() {
    if (inviteBusy || removingCode || !confirmRemoval) return
    const { code: targetCode, hide } = confirmRemoval
    setConfirmRemoval(null)
    setRemovingCode(targetCode)
    setRemovalNotice(null)
    try {
      const { data, error } = await supabase.rpc(hide ? 'hide_pending_invite' : 'delete_issued_invite', { p_code: targetCode })
      if (error) throw error
      setInviteRefresh(previous => previous + 1)
      if (data !== true) {
        setRemovalNotice({ text: copy.counselorInvite.updateUnavailable, error: true })
        return
      }
      setIssuedInvites(current => current?.filter(invite => invite.code !== targetCode) ?? null)
      if (code === targetCode) {
        setCode(null)
        setInviteName('')
        setInvitePhone('')
      }
      setRemovalNotice({ text: hide ? copy.counselorInvite.hidden : copy.counselorInvite.deleted, error: false })
    } catch {
      setRemovalNotice({ text: copy.counselorInvite.updateFailed, error: true })
    } finally {
      setRemovingCode(null)
    }
  }

  async function setNextSession(clientId: string, date: string) {
    const { error } = await supabase.rpc('start_season', { p_client: clientId, p_next_session: date })
    if (error) return alert(error.message)
    await load()
  }

  async function saveSeason(season: Season, mission: string) {
    const { error } = await supabase.from('seasons')
      .update({ assigned_mission: mission || null }).eq('id', season.id)
    if (error) return alert(error.message)
    await load()
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6 px-5 py-8">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">상담사 화면</h1>
        <button onClick={() => supabase.auth.signOut()} className="text-sm text-muted underline">로그아웃</button>
      </header>

      <section className="space-y-3 rounded-2xl bg-white p-4">
        <p className="font-semibold">{copy.counselorInvite.title}</p>
        {code ? <>
          <p role="status" className="text-sm text-muted">{copy.counselorInvite.created}</p>
          <p className="text-2xl font-bold tracking-widest">{code}</p>
          <button onClick={() => { setCode(null); setInviteName(''); setInvitePhone(''); setInviteError(null) }} className="text-sm text-muted underline">{copy.counselorInvite.another}</button>
        </> : <form onSubmit={e => { e.preventDefault(); void newInvite() }} className="space-y-3">
          <p className="text-sm text-muted">{copy.counselorInvite.guide}</p>
          <label className="block text-sm">{copy.auth.inviteName}
            <input required maxLength={80} autoComplete="off" value={inviteName} onChange={e => { setInviteName(e.target.value); setInviteError(null) }}
              className="mt-1 w-full rounded-xl border border-line px-4 py-3" />
          </label>
          <label className="block text-sm">{copy.auth.invitePhone}
            <input required type="tel" maxLength={25} autoComplete="off" placeholder={copy.auth.phonePlaceholder} value={invitePhone}
              onChange={e => { setInvitePhone(e.target.value); setInviteError(null) }} className="mt-1 w-full rounded-xl border border-line px-4 py-3" />
          </label>
          {inviteError && <p role="alert" className="text-sm text-warn">{inviteError}</p>}
          <button disabled={inviteBusy || removingCode !== null || !validInviteIdentity(inviteName, invitePhone)} className="w-full rounded-xl bg-leaf px-4 py-3 font-semibold text-white disabled:opacity-40">
            {inviteBusy ? copy.auth.busy : copy.counselorInvite.create}
          </button>
        </form>}
      </section>

      <section className="space-y-3 rounded-2xl bg-white p-4" aria-labelledby="issued-invites">
        <h2 id="issued-invites" className="font-semibold">{copy.counselorInvite.history}</h2>
        {removalNotice && <p role={removalNotice.error ? 'alert' : 'status'} className={`text-sm ${removalNotice.error ? 'text-warn' : 'text-leaf-dark'}`}>{removalNotice.text}</p>}
        {inviteListFailed && <p role="alert" className="text-sm text-warn">{copy.counselorInvite.loadError}</p>}
        {!inviteListFailed && !issuedInvites?.length &&
          <p className="text-sm text-muted">{issuedInvites ? copy.counselorInvite.empty : copy.counselorInvite.loading}</p>}
        {issuedInvites && issuedInvites.length > 0 && (
          <ul className="divide-y divide-line">
            {issuedInvites.map(invite => {
              const pending = Boolean(invite.reserved_user_id && !invite.redeemed_at)
              const isConfirming = confirmRemoval?.code === invite.code
              const actionLabel = pending ? copy.counselorInvite.hide : copy.counselorInvite.delete
              const busyLabel = pending ? copy.counselorInvite.hiding : copy.counselorInvite.deleting
              return (
              <li key={invite.code} className="py-3 first:pt-0 last:pb-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-mono font-semibold tracking-wider">{invite.code}</p>
                    {invite.invitee_name && <p className="wrap-break-word text-sm text-muted">{invite.invitee_name}</p>}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs ${invite.reserved_user_id || invite.redeemed_at ? 'bg-paper text-muted' : 'bg-leaf/10 text-leaf-dark'}`}>
                      {invite.redeemed_at ? copy.counselorInvite.used : invite.reserved_user_id ? copy.counselorInvite.pending : copy.counselorInvite.available}
                    </span>
                    {!isConfirming && (
                      <button type="button" aria-label={pending ? copy.counselorInvite.hideLabel(invite.code) : copy.counselorInvite.deleteLabel(invite.code)}
                        disabled={inviteBusy || removingCode !== null} onClick={() => setConfirmRemoval({ code: invite.code, hide: pending })}
                        className={`min-h-10 rounded-lg border border-line px-3 text-sm disabled:opacity-40 ${pending ? 'text-muted' : 'text-warn'}`}>
                        {removingCode === invite.code ? busyLabel : actionLabel}
                      </button>
                    )}
                  </div>
                </div>
                {isConfirming && (
                  <div className="mt-2 space-y-2 rounded-lg bg-paper p-3">
                    <p role="status" className="text-sm">{confirmRemoval.hide ? copy.counselorInvite.hideConfirm(invite.code) : copy.counselorInvite.deleteConfirm(invite.code)}</p>
                    <div className="flex justify-end gap-2">
                      <button type="button" onClick={() => setConfirmRemoval(null)} className="min-h-10 rounded-lg border border-line px-3 text-sm">
                        {copy.counselorInvite.cancelDelete}
                      </button>
                      <button type="button" disabled={inviteBusy || removingCode !== null} onClick={() => void removeInvite()}
                        className={`min-h-10 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40 ${confirmRemoval.hide ? 'text-ink' : 'text-warn'}`}>
                        {confirmRemoval.hide ? copy.counselorInvite.hide : copy.counselorInvite.delete}
                      </button>
                    </div>
                  </div>
                )}
              </li>
              )
            })}
          </ul>
        )}
      </section>

      {rows.map(({ client, season, report }) => (
        <section key={client.id} className="space-y-3 rounded-2xl bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="font-semibold">{client.nickname}</p>
            <span className={`text-xs ${report ? 'text-leaf-dark' : 'text-muted'}`}>{report ? '리포트 공유됨' : '미공유'}</span>
          </div>
          <SeasonEditor season={season} onNewDate={(d) => setNextSession(client.id, d)} onSave={saveSeason} />
          {report && (
            <button onClick={() => setOpen(open === client.id ? null : client.id)} className="text-sm underline">
              {open === client.id ? '리포트 닫기' : '리포트 보기'}
            </button>
          )}
          {report && open === client.id && <ReportView report={report} forCounselor />}
        </section>
      ))}
      {!rows.length && <p className="text-sm text-muted">아직 연결된 내담자가 없어요.</p>}
    </div>
  )
}

function SeasonEditor({ season, onNewDate, onSave }: {
  season: Season | null
  onNewDate: (date: string) => void
  onSave: (s: Season, mission: string) => void
}) {
  const [date, setDate] = useState('')
  const [mission, setMission] = useState(season?.assigned_mission ?? '')

  return (
    <div className="space-y-2 text-sm">
      <p className="text-muted">다음 상담일: {season?.next_session_date ?? '미정'}</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1" />
        <button disabled={!date} onClick={() => onNewDate(date)} className="rounded-lg border border-line px-3 disabled:opacity-40">
          새 시즌 시작
        </button>
      </div>
      {season && (
        <div className="flex flex-col gap-2 sm:flex-row">
          <input value={mission} onChange={(e) => setMission(e.target.value)} placeholder="이번 시즌 미션" className="min-w-0 flex-1 rounded-lg border border-line px-2 py-1" />
          <button onClick={() => onSave(season, mission)} className="rounded-lg bg-leaf px-3 text-white">저장</button>
        </div>
      )}
    </div>
  )
}
