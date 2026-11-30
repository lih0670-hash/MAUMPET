const {test} = require('node:test')
const assert = require('node:assert/strict')
const {createDemoClient,DEMO_STORAGE_KEY} = require(process.env.DEMO_TEST_MODULE)
const {daysUntil,todayKST} = require(process.env.DEMO_TEST_MODULE.replace('demo.js','calendar.js'))
function fixture(initial='2026-11-07T01:00:00Z'){
  const values=new Map([['unrelated','keep']])
  const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)}
  let now=new Date(initial)
  const client=createDemoClient(storage,()=>now)
  return {client,storage,values,advance:days=>{now=new Date(now.getTime()+days*86400000)}}
}
const check=(c,mood=3,note='가짜 테스트 문장')=>c.rpc('submit_check_in',{p_mood:mood,p_tags:['편안함'],p_note:note})
const mission=(c,id)=>c.rpc('complete_mission',{p_mission_id:id})
const read=(c,table)=>c.from(table).select('*')
const inviteData={invite_code:'DEMO01',invite_name:'체험내담자',invite_phone:'010-0000-0000'}
const identityArgs={p_name:'체험내담자',p_phone:'010-0000-0000'}
const fund=async c=>{for(const id of ['journal','walk','breath','gratitude','praise','reach_out','assigned'])assert.equal((await mission(c,id)).error,null)}

test('QR guests open the existing client screens without signup and count only after a check-in and a mission',async()=>{
 const {client,storage}=fixture()
 const completions=[]
 const guest=createDemoClient(storage,undefined,{guest:true,onPracticeCompleted:()=>completions.push('complete')})
 assert.equal((await client.auth.getSession()).data.session,null)
 const session=(await guest.auth.getSession()).data.session
 assert.equal((await read(guest,'profiles')).data[0].id,session.user.id)
 assert.equal(guest.practiceCompleted(),false)
 assert.equal((await mission(guest,'walk')).error,null)
 assert.deepEqual(completions,[])
 assert.equal((await check(guest)).error,null)
 assert.equal(guest.practiceCompleted(),true)
 assert.deepEqual(completions,['complete'])
 await mission(guest,'journal')
 const reloaded=createDemoClient(storage,undefined,{guest:true})
 assert.equal(reloaded.practiceCompleted(),true)
 assert.equal((await read(reloaded,'mission_logs')).data.length,2)
 assert.deepEqual(completions,['complete'])
})

test('QR guests get enough coins to buy the whole shop once without topping up on reload',async()=>{
 const {client,storage}=fixture()
 const balance=async c=>(await read(c,'coin_wallets')).data[0].balance
 assert.equal(await balance(client),0)
 const legacy=createDemoClient(fixture().storage)
 assert.equal((await mission(client,'walk')).error,null)
 const guest=createDemoClient(storage,undefined,{guest:true})
 assert.equal(await balance(guest),395)
 assert.equal((await read(guest,'mission_logs')).data.length,1)
 assert.equal(await balance(createDemoClient(storage,undefined,{guest:true})),395)
 const fresh=createDemoClient(fixture().storage,undefined,{guest:true})
 const items=(await read(fresh,'items')).data
 assert.equal(await balance(fresh),items.reduce((total,item)=>total+item.price,0))
 for (const item of items) assert.equal((await fresh.rpc('purchase_item',{p_item:item.id})).error,null)
 assert.equal(await balance(fresh),0)
 assert.equal((await read(fresh,'inventory')).data.length,items.length)
 assert.equal(await balance(legacy),0)
 assert.equal(await balance(guest),395)
})

test('QR guests can save and cancel a simulated schedule change without onboarding',async()=>{
 const {client,storage}=fixture()
 const clock=()=>new Date('2026-11-07T01:00:00Z')
 const guest=createDemoClient(storage,clock,{guest:true})
 const season=(await read(guest,'seasons')).data[0]
 const change={p_season:season.id,p_next_session:'2026-11-30'}
 assert.ok((await client.rpc('request_session_date',change)).error)
 const request=await guest.rpc('request_session_date',change)
 assert.equal(request.error,null)
 const reload=createDemoClient(storage,clock,{guest:true})
 assert.equal((await read(reload,'session_date_requests')).data[0].status,'pending')
 assert.equal((await reload.rpc('cancel_session_date_request',{p_request:request.data})).data,true)
 assert.equal((await read(reload,'session_date_requests')).data[0].status,'cancelled')
 assert.equal((await read(reload,'seasons')).data[0].next_session_date,season.next_session_date)
})

test('mood timeline includes late records and excludes future unrecorded days without changing gaps',()=>{
 const {moodTimelineRange}=require(process.env.DEMO_TEST_MODULE.replace('demo.js','mood-timeline.js'))
 const stats={period:{start:'2026-11-01',end:'2026-11-13'},mood_by_day:[{day:'2026-11-02',mood:3},{day:'2026-11-18',mood:4}]}
 assert.deepEqual(moodTimelineRange(stats,'2026-11-18'),{start:'2026-11-01',end:'2026-11-18',days:18})
 assert.equal(moodTimelineRange({...stats,period:{start:'2026-11-01',end:'2026-12-01'}},'2026-11-18').end,'2026-11-18')
 assert.equal(stats.mood_by_day.length,2)
})

test('private mission notes persist once, never enter reports, and breathing requires a completed timer',async()=>{
 const {client:c,storage}=fixture()
 const finish=(id,note='',seconds=null)=>c.rpc('complete_mission_with_note',{p_mission_id:id,p_note:note,p_elapsed_seconds:seconds})
 assert.ok((await finish('breath','',89)).error)
 assert.equal((await read(c,'mission_logs')).data.length,0)
 assert.equal((await finish('gratitude','private-test-note')).data.gained_coins,10)
 assert.equal((await finish('gratitude','replace')).data.gained_coins,0)
 assert.equal((await finish('breath','',90)).data.gained_coins,5)
 assert.ok((await finish('praise','x'.repeat(501))).error)
 assert.ok((await finish('praise','',-1)).error)
 const reloaded=createDemoClient(storage)
 const rows=(await read(reloaded,'mission_logs')).data
 assert.equal(rows.length,2);assert.equal(rows.find(r=>r.mission_id==='gratitude').note,'private-test-note')
 assert.equal(rows.find(r=>r.mission_id==='breath').elapsed_seconds,90)
 const season=(await read(c,'seasons')).data[0]
 const report=(await c.rpc('draft_report',{p_season:season.id})).data
 assert.ok(!JSON.stringify(report).includes('private-test-note'))
 c.switchRole('counselor');assert.deepEqual((await read(c,'mission_logs')).data,[])
})

test('bed costs 30, validates its larger rotated footprint, and preserves placement on reload',async()=>{
 const {client:c,storage}=fixture();await fund(c)
 const {clampPlacement,validPlacement}=require(process.env.DEMO_TEST_MODULE.replace('demo.js','room-placement.js'))
 const bed=(await read(c,'items')).data.find(i=>i.id==='bed')
 assert.equal(bed.price,30);assert.equal(bed.slot,'bed')
 const before=(await read(c,'coin_wallets')).data[0].balance
 assert.equal((await c.rpc('purchase_item',{p_item:'bed'})).data.balance,before-30)
 assert.ok((await c.rpc('set_pet_accessory',{p_item:'bed',p_equipped:true})).error)
 assert.ok((await c.rpc('set_room_placement',{p_item:'bed',p_placement:{surface:'floor',x:0,y:0,z:2,rotation:0}})).error)
 const position=clampPlacement(bed,{surface:'floor',x:99,y:0,z:99,rotation:90})
 assert.ok(validPlacement(bed,position))
 assert.equal((await c.rpc('set_room_placement',{p_item:'bed',p_placement:position})).error,null)
 const saved=(await read(createDemoClient(storage),'inventory')).data.find(i=>i.item_id==='bed')
 assert.equal(saved.placed,true);assert.deepEqual(saved.placement,position)
 assert.ok((await c.rpc('purchase_item',{p_item:'bed'})).error)
 assert.equal((await read(c,'coin_wallets')).data[0].balance,before-30)
})

test('ten growth thresholds migrate existing XP without resetting records and continue across seasons',async()=>{
 const {stageFor,STAGE_XP,growthProgress}=require(process.env.DEMO_TEST_MODULE.replace('demo.js','pet-growth.js'))
 STAGE_XP.forEach((xp,index)=>{assert.equal(stageFor(xp),index+1);if(index)assert.equal(stageFor(xp-1),index)})
 assert.equal(stageFor(999999),10)
 assert.deepEqual(growthProgress(4,525),{goal:600,remaining:75,percent:50})
 assert.deepEqual(growthProgress(10,1900),{goal:null,remaining:0,percent:100})
 const {client:c,storage,values}=fixture();c.reset(true)
 const before=JSON.parse(values.get(DEMO_STORAGE_KEY));before.inventory=(await read(c,'inventory')).data;before.pet.xp=1790;before.pet.stage=3
 storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(before))
 const migrated=createDemoClient(storage)
 assert.equal((await migrated.from('pets').select('*').single()).data.stage,9)
 assert.deepEqual((await read(migrated,'inventory')).data,before.inventory)
 assert.equal((await read(migrated,'coin_wallets')).data[0].balance,before.coins)
 await check(migrated)
 assert.equal((await migrated.from('pets').select('*').single()).data.stage,10)
 migrated.switchRole('counselor')
 assert.equal((await migrated.rpc('start_season',{p_client:'local-demo-client',p_next_session:'2026-12-01'})).error,null)
 migrated.switchRole('client')
 assert.equal((await migrated.from('pets').select('*').single()).data.stage,10)
 assert.equal((await migrated.from('pets').select('*').single()).data.xp,1800)
})

test('coins follow daily/weekly cadence independently of XP, and purchases spend exactly 30 once',async()=>{
 const {client:c,storage,values,advance}=fixture('2026-11-08T14:59:59Z')
 assert.ok((await c.rpc('purchase_item',{p_item:'diary',p_price:0})).error)
 await check(c)
 assert.equal((await read(c,'coin_wallets')).data[0].balance,0)
 assert.equal((await mission(c,'journal')).data.gained_coins,5)
 assert.equal((await mission(c,'journal')).data.gained_coins,0)
 const capped=await mission(c,'walk')
 assert.equal(capped.data.gained_xp,0);assert.equal(capped.data.gained_coins,5)
 assert.equal((await mission(c,'gratitude')).data.gained_coins,10)
 assert.equal((await mission(c,'gratitude')).data.gained_coins,0)
 assert.equal((await read(c,'inventory')).data.length,0)
 assert.ok((await c.rpc('purchase_item',{p_item:'diary'})).error)
 advance(1/86400) // Monday KST midnight
 assert.equal((await mission(c,'gratitude')).data.gained_coins,10)
 const before=(await c.from('pets').select('*').single()).data
 const result=await c.rpc('purchase_item',{p_item:'diary',p_price:1})
 assert.equal(result.error,null);assert.equal(result.data.balance,0)
 assert.equal((await createDemoClient(storage).from('coin_wallets').select('*')).data[0].balance,0)
 assert.equal((await read(c,'inventory')).data[0].placed,false)
 assert.deepEqual((await c.from('pets').select('*').single()).data,before)
 const saved=values.get(DEMO_STORAGE_KEY)
 assert.ok((await c.rpc('purchase_item',{p_item:'diary'})).error)
 assert.ok((await c.rpc('purchase_item',{p_item:'missing'})).error)
 assert.equal(values.get(DEMO_STORAGE_KEY),saved)
 assert.ok((await c.from('coin_wallets').update({balance:1000}).eq('client_id','local-demo-client')).error)
 assert.equal((await mission(c,'journal')).data.gained_coins,5)
 advance(1);assert.equal((await read(c,'coin_wallets')).data[0].balance,5)
})

test('old demo data preserves owned furniture and starts wallet at zero without retroactive grants',async()=>{
 const {client:c,storage,values}=fixture();c.reset(true)
 const old=JSON.parse(values.get(DEMO_STORAGE_KEY));delete old.coins
 old.inventory[0].placed=true
 storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(old))
 const reloaded=createDemoClient(storage)
 assert.equal((await read(reloaded,'coin_wallets')).data[0].balance,0)
 assert.equal((await read(reloaded,'inventory')).data.length,13)
 assert.equal((await read(reloaded,'inventory')).data[0].placed,true)
 assert.equal((await reloaded.from('pets').select('*').single()).data.xp,560)
 assert.equal((await mission(reloaded,'walk')).data.gained_coins,5)
})

test('free placement validates geometry and persists owned furniture without changing rewards',async()=>{
 const {defaultPlacement,validPlacement,clampPlacement,nudgePlacement}=require(process.env.DEMO_TEST_MODULE.replace('demo.js','room-placement.js'))
 const {client:c,storage,advance}=fixture()
 const items=(await read(c,'items')).data
 for(const item of items){
  if(item.slot==='accessory')continue
  assert.ok(validPlacement(item,defaultPlacement(item)),item.id)
  const edge=clampPlacement(item,{surface:'floor',x:999,y:999,z:-999,rotation:450})
  assert.ok(validPlacement(item,edge),item.id)
  assert.ok(validPlacement(item,nudgePlacement(item,edge,1,-1)),item.id)
 }
 const position={surface:'floor',x:1.2,y:0,z:1.1,rotation:90}
 assert.ok((await c.rpc('set_room_placement',{p_item:'diary',p_placement:position})).error)
 await fund(c)
 assert.equal((await c.rpc('purchase_item',{p_item:'diary'})).error,null)
 const xp=(await c.from('pets').select('*').single()).data.xp
 for(const invalid of [{...position,x:99},{...position,y:1},{...position,rotation:45},{...position,surface:'left'},{...position,x:NaN},{}]){
  assert.ok((await c.rpc('set_room_placement',{p_item:'diary',p_placement:invalid})).error)
 }
 assert.equal((await c.rpc('set_room_placement',{p_item:'diary',p_placement:position})).error,null)
 await c.rpc('set_room_item',{p_item:'diary',p_placed:false})
 const row=(await createDemoClient(storage).from('inventory').select('*')).data[0]
 assert.equal(row.placed,false);assert.deepEqual(row.placement,position)
 assert.equal((await c.from('pets').select('*').single()).data.xp,xp)
 advance(1);await mission(c,'walk')
 assert.equal((await c.rpc('purchase_item',{p_item:'cushion'})).error,null)
 const sofa=items.find(item=>item.id==='cushion')
 for(const rotation of [0,90,180,270]){
  const p=clampPlacement(sofa,{...defaultPlacement(sofa),rotation})
  assert.equal((await c.rpc('set_room_placement',{p_item:'cushion',p_placement:p})).error,null)
 }
 assert.ok((await c.rpc('set_room_placement',{p_item:'frame',p_placement:position})).error)
})

test('sunglasses are purchased once, equipped on the pet, persisted, and cannot be floor furniture',async()=>{
 const {client:c,storage,values}=fixture()
 assert.ok((await c.rpc('set_pet_accessory',{p_item:'sneakers',p_equipped:true})).error)
 await fund(c)
 assert.equal((await c.rpc('purchase_item',{p_item:'sneakers'})).error,null)
 const before=(await read(c,'coin_wallets')).data[0].balance
 assert.equal((await c.rpc('set_pet_accessory',{p_item:'sneakers',p_equipped:true})).error,null)
 const reloaded=createDemoClient(storage)
 const row=(await read(reloaded,'inventory')).data.find(i=>i.item_id==='sneakers')
 assert.equal(row.equipped,true);assert.equal(row.placed,false)
 assert.ok((await c.rpc('set_room_item',{p_item:'sneakers',p_placed:true})).error)
 assert.ok((await c.rpc('set_room_placement',{p_item:'sneakers',p_placement:{surface:'floor',x:0,y:0,z:0,rotation:0}})).error)
 assert.ok((await c.rpc('set_pet_accessory',{p_item:'diary',p_equipped:true})).error)
 assert.ok((await c.rpc('set_pet_accessory',{p_item:'sneakers',p_equipped:null})).error)
 assert.equal((await c.rpc('set_pet_accessory',{p_item:'sneakers',p_equipped:false})).error,null)
 assert.equal((await read(c,'coin_wallets')).data[0].balance,before)
 const legacy=JSON.parse(values.get(DEMO_STORAGE_KEY));legacy.inventory[0].placed=true;legacy.inventory[0].placement={x:1}
 storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(legacy))
 const migrated=(await read(createDemoClient(storage),'inventory')).data[0]
 assert.equal(migrated.placed,false);assert.equal(migrated.placement,null)
 assert.equal(migrated.item_id,'sneakers')
})

test('wardrobe allows glasses and a hat together with one of three outfits and footwear',async()=>{
 const {client:c,storage}=fixture();c.reset(true)
 const wear=(id,on=true)=>c.rpc('set_pet_accessory',{p_item:id,p_equipped:on})
 const equipped=async()=> (await read(c,'inventory')).data.filter(i=>i.equipped).map(i=>i.item_id).sort()
 const all=(await read(c,'items')).data
 assert.equal(all.filter(i=>i.slot!=='accessory').length,3)
 assert.equal(all.filter(i=>i.slot==='accessory').length,10)
 assert.equal(all.filter(i=>i.wear_slot==='body').length,3)
 assert.equal(all.filter(i=>i.wear_slot==='lower').length,3)
 for(const id of ['frame','trophy','sneakers'])assert.equal((await wear(id)).error,null)
 assert.deepEqual(await equipped(),['frame','sneakers','trophy'])
 assert.equal((await wear('phone')).error,null)
 assert.deepEqual(await equipped(),['frame','phone','trophy'])
 assert.equal((await wear('season_star')).error,null)
 assert.deepEqual(await equipped(),['frame','phone','season_star','trophy'])
 assert.equal((await wear('cap')).error,null)
 assert.deepEqual(await equipped(),['cap','frame','phone','trophy'])
 assert.equal((await wear('season_star')).error,null)
 assert.equal((await wear('hoodie')).error,null)
 assert.equal((await wear('boots')).error,null)
 assert.deepEqual(await equipped(),['boots','hoodie','phone','season_star'])
 assert.equal((await wear('shirt_stripe')).error,null)
 assert.equal((await wear('loafers')).error,null)
 assert.deepEqual(await equipped(),['loafers','phone','season_star','shirt_stripe'])
 assert.deepEqual((await read(createDemoClient(storage),'inventory')).data.filter(i=>i.equipped).map(i=>i.item_id).sort(),['loafers','phone','season_star','shirt_stripe'])
 assert.equal((await wear('season_star',false)).error,null)
 assert.deepEqual(await equipped(),['loafers','phone','shirt_stripe'])
 assert.ok((await wear('diary')).error)
 for(const item of all.filter(i=>i.slot==='accessory'))assert.ok((await c.rpc('set_room_item',{p_item:item.id,p_placed:true})).error)
})
test('new demo starts signed out with no profile or records',async()=>{
 const {client:c}=fixture();assert.equal((await c.auth.getSession()).data.session,null)
 assert.equal((await read(c,'profiles')).data.length,0)
 assert.equal((await read(c,'check_ins')).data.length,0)
 assert.equal((await c.from('pets').select('*').single()).data.xp,0)
})

test('signup requires a valid counselor invitation even when called directly',async()=>{
 const {client:c,values}=fixture(), before=values.get(DEMO_STORAGE_KEY)
 assert.equal((await c.rpc('validate_invite',{p_code:''})).data,false)
 assert.equal((await c.rpc('validate_invite',{p_code:'WRONG1'})).data,false)
 assert.equal((await c.rpc('validate_invite',{p_code:' demo01 ',...identityArgs})).data,true)
 assert.equal((await c.rpc('validate_invite',{p_code:'DEMO01'})).data,false)
 assert.equal((await c.rpc('validate_invite',{p_code:'DEMO01',...identityArgs,p_name:'다른 사람'})).data,false)
 assert.equal((await c.rpc('validate_invite',{p_code:'DEMO01',...identityArgs,p_phone:'010-1111-1111'})).data,false)
 assert.equal(values.get(DEMO_STORAGE_KEY),before) // validation does not consume a code or create a session
 const credentials={email:'preview@example.com',password:'not-saved'}
 assert.ok((await c.auth.signUp(credentials)).error)
 assert.ok((await c.auth.signUp({...credentials,options:{data:{invite_code:'WRONG1'}}})).error)
 assert.equal((await c.auth.getSession()).data.session,null)
 assert.equal(values.get(DEMO_STORAGE_KEY),before)
 assert.ok((await c.auth.signUp({...credentials,options:{data:{...inviteData,invite_phone:'01011111111'}}})).error)
 assert.equal((await c.auth.signUp({...credentials,options:{data:{...inviteData,invite_code:' demo01 '}}})).error,null)
 assert.equal((await c.rpc('onboard',{p_nickname:'초대 사용자',p_pet_name:'새싹',p_sensitive_consent:true})).error,null)
 assert.equal((await c.from('assignments').select('*').single()).data.counselor_id,'local-demo-counselor')
})

test('signup, onboarding, reload and signout preserve records without storing credentials',async()=>{
 const {client:c,storage,values}=fixture()
 const credentials={email:'sample@example.com',password:'demo-password',options:{data:inviteData}}
 assert.ok((await c.auth.signInWithPassword(credentials)).error)
 assert.equal((await c.auth.signUp(credentials)).error,null)
 assert.ok((await c.auth.getSession()).data.session)
 assert.equal((await read(c,'profiles')).data.length,0)
 assert.ok((await c.rpc('onboard',{p_nickname:'하늘',p_pet_name:'구름',p_sensitive_consent:false})).error)
 assert.equal((await c.rpc('onboard',{p_nickname:'하늘',p_pet_name:'구름',p_sensitive_consent:true})).error,null)
 assert.equal((await c.from('profiles').select('*').single()).data.nickname,'하늘')
 assert.equal((await c.from('pets').select('*').single()).data.name,'구름')
 await check(c)
 const reloaded=createDemoClient(storage)
 assert.ok((await reloaded.auth.getSession()).data.session)
 await reloaded.auth.signOut()
 assert.equal((await reloaded.auth.getSession()).data.session,null)
 assert.equal((await read(reloaded,'check_ins')).data.length,1)
 assert.equal((await reloaded.auth.signInWithPassword(credentials)).error,null)
 const saved=values.get(DEMO_STORAGE_KEY)
 assert.equal(saved.includes(credentials.email),false)
 assert.equal(saved.includes(credentials.password),false)
 reloaded.reset(false)
 assert.equal((await reloaded.auth.getSession()).data.session,null)
})

test('counselor preregisters identity and issued code accepts only that person once',async()=>{
 const {client:c,storage,advance}=fixture()
 assert.ok((await c.rpc('create_invite',{p_name:'가상 테스트',p_phone:'01011110000'})).error)
 c.reset(true);c.switchRole('counselor')
 assert.ok((await c.rpc('create_invite',{p_name:'가상 테스트',p_phone:'010abc11110000'})).error)
 const created=await c.rpc('create_invite',{p_name:'  가상   테스트  ',p_phone:'010-1111-0000'})
 assert.equal(created.error,null);assert.match(created.data,/^[A-Z0-9]{6}$/)
 advance(1)
 const newer=await c.rpc('create_invite',{p_name:'두 번째 테스트',p_phone:'01011110001'})
 assert.equal(newer.error,null)
 const reloaded=createDemoClient(storage)
 const issued=await read(reloaded,'invites').order('created_at',{ascending:false})
 assert.deepEqual(issued.data.map(invite=>invite.code),[newer.data,created.data])
 assert.equal(issued.data[1].invitee_name,'가상 테스트')
 assert.equal(issued.data[1].reserved_user_id,null)
 assert.equal('invitee_phone' in issued.data[1],false)
 assert.equal((await c.rpc('delete_unused_invite',{p_code:'DEMO01'})).data,false)
 await c.auth.signOut()
 assert.deepEqual((await read(reloaded,'invites')).data,[])
 assert.equal((await c.rpc('delete_unused_invite',{p_code:newer.data})).data,false)
 const args={p_code:created.data,p_name:'가상 테스트',p_phone:'01011110000'}
 assert.equal((await c.rpc('validate_invite',args)).data,true)
 assert.equal((await c.rpc('validate_invite',{...args,p_phone:'01022220000'})).data,false)
 assert.equal((await c.rpc('validate_invite',{...args,p_name:'가상 다른이'})).data,false)
 const credentials={email:'test@example.com',password:'not-persisted',options:{data:{invite_code:created.data,invite_name:'가상 테스트',invite_phone:'010 1111 0000'}}}
 assert.equal((await c.auth.signUp(credentials)).error,null)
 assert.deepEqual((await read(c,'invites')).data,[])
 assert.equal((await c.rpc('hide_pending_invite',{p_code:created.data})).data,false)
 c.switchRole('counselor')
 const pending=(await read(c,'invites').eq('code',created.data).single()).data
 assert.ok(pending.reserved_user_id)
 assert.equal(pending.redeemed_at,null)
 assert.equal((await c.rpc('delete_unused_invite',{p_code:created.data})).data,false)
 assert.equal((await c.rpc('delete_issued_invite',{p_code:created.data})).data,false)
 assert.equal((await c.rpc('hide_pending_invite',{p_code:newer.data})).data,false)
 assert.equal((await c.rpc('hide_pending_invite',{p_code:created.data})).data,true)
 assert.equal((await c.rpc('hide_pending_invite',{p_code:created.data})).data,true)
 assert.deepEqual((await read(reloaded,'invites').is('counselor_hidden_at',null)).data.map(invite=>invite.code),[newer.data])
 assert.equal((await c.rpc('delete_unused_invite',{p_code:newer.data.toLowerCase()})).data,true)
 assert.deepEqual((await read(reloaded,'invites')).data.map(invite=>invite.code),[created.data])
 assert.equal((await c.rpc('delete_unused_invite',{p_code:newer.data})).data,false)
 const replacement=await c.rpc('create_invite',{p_name:'두 번째 테스트',p_phone:'01011110001'})
 assert.notEqual(replacement.data,newer.data)
 c.switchRole('client')
 assert.equal((await c.rpc('delete_issued_invite',{p_code:replacement.data})).data,false)
 assert.equal((await c.rpc('validate_invite',args)).data,false)
 assert.ok((await c.auth.signUp(credentials)).error)
 assert.equal((await c.rpc('onboard',{p_nickname:'하늘',p_pet_name:'구름',p_sensitive_consent:true})).error,null)
 await check(c)
 c.switchRole('counselor')
 assert.ok((await read(reloaded,'invites').eq('code',created.data).single()).data.redeemed_at)
 assert.equal((await read(reloaded,'invites').is('counselor_hidden_at',null).eq('code',created.data)).data.length,0)
 assert.equal((await c.rpc('delete_unused_invite',{p_code:created.data})).data,false)
 assert.equal((await c.rpc('delete_issued_invite',{p_code:created.data})).data,true)
 assert.deepEqual((await read(reloaded,'invites')).data.map(invite=>invite.code),[replacement.data])
 c.switchRole('client')
 assert.equal((await c.from('profiles').select('*').single()).data.nickname,'하늘')
 assert.equal((await read(c,'check_ins')).data.length,19)
})

test('existing demo records open signup without losing progress',async()=>{
 const {client:c,storage,values}=fixture();c.reset(true)
 const oldState=JSON.parse(values.get(DEMO_STORAGE_KEY));delete oldState.entry
 storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(oldState))
 const migrated=createDemoClient(storage)
 assert.equal((await migrated.auth.getSession()).data.session,null)
 assert.equal((await read(migrated,'check_ins')).data.length,18)
 assert.equal((await migrated.from('pets').select('*').single()).data.xp,560)
})
test('check edits have no extra reward; mood does not affect XP; daily cap applies',async()=>{
 const {client:c}=fixture()
 assert.equal((await check(c,1)).data.gained_xp,10)
 assert.equal((await check(c,5)).data.gained_xp,0)
 assert.equal((await mission(c,'walk')).data.gained_xp,10)
 assert.equal((await mission(c,'breath')).data.gained_xp,0)
 assert.equal((await read(c,'check_ins')).data.length,1)
 assert.equal((await read(c,'inventory')).data.length,0)
 assert.equal((await read(c,'coin_wallets')).data[0].balance,10)
})
test('daily, weekly, and season missions cannot farm XP by repeated clicks',async()=>{
 const {client:c,advance}=fixture()
 for(const id of ['journal','gratitude','assigned']){
   assert.ok((await mission(c,id)).data.gained_xp>0)
   assert.equal((await mission(c,id)).data.gained_xp,0)
 }
 advance(1)
 assert.equal((await mission(c,'journal')).data.gained_xp,10)
 assert.equal((await mission(c,'gratitude')).data.gained_xp,0)
 advance(1) // Monday, new ISO week in KST
 assert.equal((await mission(c,'gratitude')).data.gained_xp,20)
 assert.equal((await mission(c,'assigned')).data.gained_xp,0)
})
test('sample reset is idempotent with 18 days, 36 logs, 13 items and 560 XP',async()=>{
 const {client:c,values}=fixture()
 for(let i=0;i<2;i++){
  c.reset(true)
  const state=JSON.parse(values.get(DEMO_STORAGE_KEY))
  assert.equal(state.checks.length,18);assert.equal(state.logs.length,36)
  assert.equal(state.inventory.length,13);assert.equal(state.pet.xp,560);assert.equal(state.pet.stage,4)
  assert.equal(state.ledger.reduce((n,l)=>n+l.amount,0),560)
  assert.equal(state.checks.some(c=>c.day==='2026-11-07'),false)
 }
 assert.equal(values.get('unrelated'),'keep')
})

test('room starts empty; purchased furniture can be placed, reloaded and stored without changing rewards',async()=>{
 const {client:c,storage,values}=fixture()
 assert.equal((await read(c,'inventory')).data.length,0)
 assert.ok((await c.rpc('set_room_item',{p_item:'diary',p_placed:true})).error)
 await fund(c)
 assert.equal((await c.rpc('purchase_item',{p_item:'diary'})).error,null)
 const inventory=(await read(c,'inventory')).data
 assert.equal(inventory.length,1);assert.equal(inventory[0].placed,false)
 const before=JSON.parse(values.get(DEMO_STORAGE_KEY))
 assert.equal((await c.rpc('set_room_item',{p_item:'diary',p_placed:true})).error,null)
 const reloaded=createDemoClient(storage)
 assert.equal((await read(reloaded,'inventory')).data[0].placed,true)
 assert.equal((await reloaded.rpc('set_room_item',{p_item:'diary',p_placed:true})).error,null)
 assert.equal((await reloaded.rpc('set_room_item',{p_item:'diary',p_placed:false})).error,null)
 const after=JSON.parse(values.get(DEMO_STORAGE_KEY))
 assert.equal(after.inventory.length,1);assert.equal(after.inventory[0].placed,false)
 assert.deepEqual(after.pet,before.pet);assert.deepEqual(after.logs,before.logs);assert.deepEqual(after.ledger,before.ledger)
 const saved=values.get(DEMO_STORAGE_KEY)
 assert.ok((await c.rpc('set_room_item',{p_item:'diary',p_placed:'true'})).error)
 assert.ok((await c.rpc('set_room_item',{p_item:'cushion',p_placed:true})).error)
 assert.equal(values.get(DEMO_STORAGE_KEY),saved)
})

test('legacy collected items stay in storage and sample items are not placed automatically',async()=>{
 const {client:c,storage,values}=fixture();c.reset(true)
 const old=JSON.parse(values.get(DEMO_STORAGE_KEY));old.inventory.forEach(row=>delete row.placed)
 storage.setItem(DEMO_STORAGE_KEY,JSON.stringify(old))
 const migrated=createDemoClient(storage)
 assert.equal((await read(migrated,'inventory')).data.length,13)
 assert.equal((await read(migrated,'inventory')).data.some(row=>row.placed),false)
 assert.equal((await migrated.rpc('set_room_item',{p_item:'cushion',p_placed:true})).error,null)
 assert.equal((await read(migrated,'inventory')).data.find(row=>row.item_id==='cushion').placed,true)
})
test('browser reload preserves data; XP reaches stage 2 then stage 3',async()=>{
 const {client:c,storage,advance}=fixture()
 for(let day=0;day<15;day++){
  await check(c);await mission(c,'walk')
  if(day===4)assert.equal((await c.from('pets').select('*').single()).data.stage,2)
  advance(1)
 }
 const reloaded=createDemoClient(storage)
 const pet=(await reloaded.from('pets').select('*').single()).data
 assert.equal(pet.xp,300);assert.equal(pet.stage,3)
})
test('report uses local statistics, omits raw notes, and shares only after confirmation',async()=>{
 const {client:c}=fixture();c.reset(true)
 const season=(await c.from('seasons').select('*').eq('status','active').single()).data
 const draft=await c.rpc('draft_report',{p_season:season.id})
 assert.equal(draft.error,null);assert.equal(draft.data.stats.days_recorded,18)
 assert.equal(draft.data.summary,null);assert.equal(JSON.stringify(draft.data).includes('[데모]'),false)
 c.switchRole('counselor')
 assert.equal((await read(c,'reports')).data.length,0)
 assert.equal((await read(c,'check_ins')).data.length,0)
 c.switchRole('client')
 await c.rpc('review_report',{p_report:draft.data.id,p_hidden:['mood'],p_note:'상담에서 다룰 주제',p_share:true})
 c.switchRole('counselor')
 assert.equal((await read(c,'reports')).data.length,0)
 const report=(await c.rpc('get_counselor_reports')).data[0]
 assert.deepEqual(report.stats.mood_by_day,[])
 assert.deepEqual(report.hidden_fields,['mood']);assert.equal(report.client_note,'상담에서 다룰 주제')
 c.switchRole('client');await c.rpc('review_report',{p_report:draft.data.id,p_hidden:[],p_share:false})
 c.switchRole('counselor');assert.equal((await read(c,'reports')).data.length,0)
})
test('new season preserves pet growth and previous records; stats cover new season only',async()=>{
 const {client:c}=fixture();c.reset(true)
 c.switchRole('counselor')
 const started=await c.rpc('start_season',{p_client:'local-demo-client',p_next_session:'2026-12-01'})
 assert.equal(started.error,null)
 c.switchRole('client')
 const draft=await c.rpc('draft_report',{p_season:started.data})
 assert.equal(draft.data.stats.days_recorded,0)
 assert.equal((await c.from('pets').select('*').single()).data.xp,560)
 assert.equal((await read(c,'check_ins')).data.length,18)
})

test('editing records blocks stale sharing; rebuild preserves choices and requires sharing again', async () => {
 const {client:c}=fixture();c.reset(true)
 const season=(await c.from('seasons').select('*').eq('status','active').single()).data
 const original=(await c.rpc('draft_report',{p_season:season.id})).data
 await c.rpc('review_report',{p_report:original.id,p_hidden:['summary'],p_note:'검토할 주제',p_share:true})
 await check(c,4,'수정한 가상 기록')
 assert.equal((await read(c,'reports')).data[0].stats.source_stale,true)
 assert.ok((await c.rpc('review_report',{p_report:original.id,p_hidden:['summary'],p_share:true})).error)
 const rebuilt=(await c.rpc('draft_report',{p_season:season.id})).data
 assert.equal(rebuilt.shared_at,null)
 assert.equal(rebuilt.stats.source_stale,false)
 assert.deepEqual(rebuilt.hidden_fields,['summary'])
 assert.equal(rebuilt.client_note,'검토할 주제')
})
test('changing a consultation date preserves the season, existing records, and shared report', async () => {
  const { client } = fixture()
  client.reset(true)
  const season = (await read(client, 'seasons')).data[0]
  const draft = (await client.rpc('draft_report', { p_season: season.id })).data
  await client.rpc('review_report', { p_report: draft.id, p_hidden: ['summary'], p_share: true })
  const before = await Promise.all(['check_ins', 'mission_logs'].map(table => read(client, table)))
  const change = (id, date) => client.rpc('reschedule_season', { p_season: id, p_next_session: date })

  assert.ok((await change(season.id, '2026-11-20')).error)
  client.switchRole('counselor')
  assert.equal((await change(season.id, '2026-11-24')).data, true)
  assert.equal((await change('unrelated-season', '2026-11-25')).data, false)
  assert.ok((await change(season.id, '2026-11-06')).error)
  client.switchRole('client')

  assert.deepEqual((await read(client, 'seasons')).data, [{ ...season, next_session_date: '2026-11-24' }])
  assert.deepEqual(await Promise.all(['check_ins', 'mission_logs'].map(table => read(client, table))), before)
  const staleReport = (await read(client, 'reports')).data[0]
  assert.equal(staleReport.shared_at !== null, true)
  assert.equal(staleReport.stats.source_stale, true)
  client.switchRole('counselor')
  await client.rpc('start_season', { p_client: season.client_id, p_next_session: '2026-12-01' })
  assert.equal((await change(season.id, '2026-12-02')).data, false)
})
test('appointment change requires approval and preserves confirmed date, records and report until approved', async () => {
  const {client:c,storage}=fixture(); c.reset(true)
  const season=(await read(c,'seasons')).data[0]
  const report=(await c.rpc('draft_report',{p_season:season.id})).data
  const before=await Promise.all(['check_ins','mission_logs','pets'].map(t=>read(c,t)))
  const request=date=>c.rpc('request_session_date',{p_season:season.id,p_next_session:date})
  assert.ok((await request(season.next_session_date)).error)
  assert.ok((await request('2026-11-06')).error)
  const sent=await request('2026-12-01'); assert.equal(sent.error,null)
  assert.equal((await request('2026-12-01')).data,sent.data)
  assert.ok((await request('2026-12-02')).error)
  assert.ok((await c.rpc('request_session_date',{p_season:'other',p_next_session:'2026-12-01'})).error)
  assert.ok((await c.rpc('review_session_date_request',{p_request:sent.data,p_approve:true})).error)
  assert.ok((await c.rpc('start_season',{p_client:season.client_id,p_next_session:'2026-12-01'})).error)
  assert.equal((await read(c,'seasons')).data[0].next_session_date,season.next_session_date)
  assert.equal((await read(c,'reports')).data[0].stats.source_stale,false)
  assert.equal((await read(createDemoClient(storage),'session_date_requests')).data[0].status,'pending')
  c.switchRole('counselor')
  assert.equal((await c.rpc('review_session_date_request',{p_request:sent.data,p_approve:true})).data,true)
  assert.equal((await c.rpc('review_session_date_request',{p_request:sent.data,p_approve:false})).data,false)
  c.switchRole('client')
  assert.equal((await read(c,'seasons')).data[0].next_session_date,'2026-12-01')
  assert.equal((await read(c,'reports')).data[0].id,report.id)
  assert.equal((await read(c,'reports')).data[0].stats.source_stale,true)
  assert.deepEqual(await Promise.all(['check_ins','mission_logs','pets'].map(t=>read(c,t))),before)
})
test('appointment rejection, withdrawal, expiry and closed seasons never change the confirmed date', async () => {
  const {client:c,advance}=fixture();c.reset(true)
  const season=(await read(c,'seasons')).data[0]
  const request=date=>c.rpc('request_session_date',{p_season:season.id,p_next_session:date})
  const review=(id,approve)=>c.rpc('review_session_date_request',{p_request:id,p_approve:approve})
  const cancelled=(await request('2026-12-01')).data
  assert.equal((await c.rpc('cancel_session_date_request',{p_request:cancelled})).data,true)
  c.switchRole('counselor');assert.equal((await review(cancelled,true)).data,false);c.switchRole('client')
  const rejected=(await request('2026-12-01')).data
  c.switchRole('counselor');assert.equal((await review(rejected,false)).data,true);c.switchRole('client')
  assert.equal((await read(c,'seasons')).data[0].next_session_date,season.next_session_date)
  const expired=(await request('2026-11-09')).data;advance(3)
  c.switchRole('counselor');assert.equal((await review(expired,true)).data,false);c.switchRole('client')
  assert.equal((await read(c,'session_date_requests')).data.find(r=>r.id===expired).status,'expired')
  const closed=(await request('2026-12-01')).data
  c.switchRole('counselor');await c.rpc('start_season',{p_client:season.client_id,p_next_session:'2026-12-02'})
  assert.equal((await review(closed,true)).data,false)
  assert.equal((await read(c,'session_date_requests')).data.find(r=>r.id===closed).status,'expired')
})
test('crisis text only sets report flag; does not automatically share',async()=>{
 const {client:c}=fixture();await check(c,1,'죽고 싶어')
 const season=(await c.from('seasons').select('*').single()).data
 const report=(await c.rpc('draft_report',{p_season:season.id})).data
 assert.equal(report.safety_flag,true);assert.equal(report.shared_at,null)
})
test('invalid inputs and quota errors do not save partial state',async()=>{
 const {client:c,storage,values}=fixture()
 const before=values.get(DEMO_STORAGE_KEY)
 assert.ok((await check(c,6)).error)
 assert.ok((await mission(c,'missing')).error)
 assert.equal(values.get(DEMO_STORAGE_KEY),before)
 storage.setItem=()=>{throw new Error('QuotaExceededError')}
 assert.ok((await check(c)).error)
 assert.equal(values.get(DEMO_STORAGE_KEY),before)
})
test('KST midnight uses the correct day independently of machine timezone',()=>{
 assert.equal(todayKST(new Date('2026-11-06T14:59:00Z')),'2026-11-06')
 assert.equal(todayKST(new Date('2026-11-06T15:00:00Z')),'2026-11-07')
})

test('the counseling date remains current through the end of that day in Korea',()=>{
 const nextSession='2026-11-23'
 assert.equal(daysUntil(nextSession,new Date('2026-11-20T15:00:00Z')),2)
 assert.equal(daysUntil(nextSession,new Date('2026-11-22T14:59:59Z')),1)
 assert.equal(daysUntil(nextSession,new Date('2026-11-23T14:59:59Z')),0)
 assert.equal(daysUntil(nextSession,new Date('2026-11-23T15:00:00Z')),-1)
 assert.equal(daysUntil('2026-02-30'),null)
})

test('completion status and rewards reset at KST midnight and Monday without deleting logs',async()=>{
 const {missionCompleted}=require(process.env.DEMO_TEST_MODULE.replace('demo.js','mission-period.js'))
 const {client:c,advance}=fixture('2026-11-08T14:59:59Z') // Sunday 23:59:59 KST
 const missions=(await read(c,'missions')).data
 const basic=missions.find(m=>m.id==='walk'), weekly=missions.find(m=>m.id==='gratitude')
 await mission(c,'walk');await mission(c,'gratitude')
 const logs=(await read(c,'mission_logs')).data
 assert.equal(missionCompleted(basic,logs,'2026-11-08',null),true)
 assert.equal(missionCompleted(weekly,logs,'2026-11-08',null),true)
 advance(1/86400) // Monday 00:00:00 KST
 assert.equal(missionCompleted(basic,logs,'2026-11-09',null),false)
 assert.equal(missionCompleted(weekly,logs,'2026-11-09',null),false)
 assert.equal((await mission(c,'walk')).data.gained_xp,10)
 assert.equal((await mission(c,'gratitude')).data.gained_xp,20)
 const mondayLogs=(await read(c,'mission_logs')).data
 assert.equal(missionCompleted(basic,mondayLogs,'2026-11-10',null),false)
 assert.equal(missionCompleted(weekly,mondayLogs,'2026-11-10',null),true)
 assert.equal(mondayLogs.length,4)
})
