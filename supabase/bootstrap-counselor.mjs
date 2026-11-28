// Run only from this owner's computer/server. Never imported into the web app.
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { randomUUID } from 'node:crypto'
const require = createRequire(new URL('../web/package.json', import.meta.url))
const { createClient } = require('@supabase/supabase-js')
const config = Object.fromEntries(readFileSync(new URL('../ai/.env', import.meta.url), 'utf8').split(/\r?\n/).filter(line => line && !line.startsWith('#')).map(line => {const index=line.indexOf('=');return [line.slice(0,index),line.slice(index+1)]}))
const email = process.argv[2]?.trim()
if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Provide the first counselor email as an argument.')
const admin = createClient(config.SUPABASE_URL, config.SUPABASE_SECRET_KEY || config.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false, autoRefreshToken: false } })
const users = await admin.auth.admin.listUsers({ page: 1, perPage: 1000 })
if (users.error) throw new Error(users.error.message)
let user = users.data.users.find(entry => entry.email?.toLowerCase() === email.toLowerCase())
if (user && user.app_metadata.maumpet_admin_created !== true) throw new Error('Existing account has no administrator bootstrap marker. Do not change its role automatically.')
if (!user) {
  const pending = await admin.from('admin_signup_reservations').select('user_id').eq('email',email.toLowerCase()).maybeSingle()
  if (pending.error) throw new Error(pending.error.message)
  const id = pending.data?.user_id ?? randomUUID()
  if (!pending.data) {
    const reservation = await admin.from('admin_signup_reservations').insert({user_id:id,email:email.toLowerCase()})
    if (reservation.error) throw new Error(reservation.error.message)
  }
  const created = await admin.auth.admin.createUser({ id, email, email_confirm: false, app_metadata: { maumpet_admin_created: true } })
  if (created.error) throw new Error(created.error.message)
  user = created.data.user
}
if (!user) throw new Error('Account was not created.')
const previous = await admin.from('profiles').select('id,role').eq('id',user.id).maybeSingle()
if (previous.error) throw new Error(previous.error.message)
if (previous.data && previous.data.role !== 'counselor') throw new Error('An existing client profile must not be promoted by this setup script.')
if (!previous.data) {
  const profile = await admin.from('profiles').insert({id:user.id,org_id:'00000000-0000-0000-0000-000000000001',role:'counselor',nickname:'운영 상담사'})
  if (profile.error) throw new Error('Account exists but counselor profile was not created: '+profile.error.message)
}
console.log(JSON.stringify({counselor_id:user.id,profile_ready:true,password_created:false,email_confirmed:Boolean(user.email_confirmed_at)}))
