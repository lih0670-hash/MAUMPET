import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import PetHabitat from '../components/PetHabitat'
import { isLocalDemo, supabase } from '../lib/supabase'
import { isPresentation } from '../lib/presentation'
import { useClientData } from '../lib/data'
import { copy } from '../copy'
import type { InventoryItem, Item, PurchaseState, RoomPlacement } from '../lib/types'
import { clampPlacement, nudgePlacement, resolvePlacement, wallItem, type SceneItem } from '../lib/room-placement'

export default function Room() {
  const { pet, userId } = useClientData()
  const [items, setItems] = useState<Item[]>([])
  const [inventory, setInventory] = useState<InventoryItem[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [balance, setBalance] = useState(0)
  const [view, setView] = useState<'inventory' | 'shop'>('inventory')
  const [category, setCategory] = useState<'all' | 'furniture' | 'wearables'>('all')
  const [notice, setNotice] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [draft, setDraft] = useState<{ itemId: string; placement: RoomPlacement } | null>(null)
  const [preview, setPreview] = useState(false)
  const scene = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!userId) return
    let cancelled = false
    setLoading(true)
    void Promise.all([
      supabase.from('items').select('*'),
      supabase.from('inventory').select('*').eq('client_id', userId),
      supabase.from('coin_wallets').select('*').eq('client_id', userId).maybeSingle(),
    ]).then(([all, inv, wallet]) => {
      if (cancelled) return
      if (all.error || inv.error || wallet.error) { setError(copy.habitat.loadError); return }
      setItems(all.data); setInventory(inv.data); setBalance(wallet.data?.balance ?? 0)
    }).catch(() => { if (!cancelled) setError(copy.habitat.loadError) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [userId])

  const collected = items.filter(item => inventory.some(row => row.item_id === item.id))
  const placed: SceneItem[] = items.filter(item => item.slot !== 'accessory' && inventory.some(row => row.item_id === item.id && row.placed))
    .map(item => ({ ...item, placement: inventory.find(row => row.item_id === item.id)?.placement }))
  const selectedItem = items.find(item => item.id === selected)
  const selectedInventory = inventory.find(row => row.item_id === selected)
  const displayed = (view === 'shop' ? items : collected).filter(item=>category==='all' || (category==='wearables' ? item.slot==='accessory' : item.slot!=='accessory'))
  const draftItem = items.find(item => item.id === draft?.itemId)
  const editingItem = draftItem && draft ? { ...draftItem, placement: draft.placement } : null
  const equipped = items.filter(item => item.slot === 'accessory' && inventory.some(row => row.item_id === item.id && row.equipped))
  const visibleItems = [...(editingItem ? [...placed.filter(item => item.id !== editingItem.id), editingItem] : placed), ...equipped]

  async function toggleAccessory() {
    if (!selectedItem || !selectedInventory || saving) return
    const itemId=selectedItem.id, next=!selectedInventory.equipped
    setSaving(true); setError(null)
    try {
      const result=await supabase.rpc('set_pet_accessory', {p_item:itemId,p_equipped:next})
      if(result.error)throw new Error(result.error.message)
      setInventory(rows=>rows.map(row=>row.item_id===itemId ? {...row,equipped:next,placed:false,placement:null} : next && items.find(item=>item.id===row.item_id)?.wear_slot===selectedItem.wear_slot ? {...row,equipped:false} : row))
    } catch { setError(copy.shop.equipError) }
    finally { setSaving(false) }
  }

  async function purchase() {
    if (!selectedItem || selectedInventory || saving) return
    setSaving(true); setError(null); setNotice(null)
    try {
      const result = await supabase.rpc('purchase_item', { p_item: selectedItem.id })
      if (result.error) {
        const wallet = await supabase.from('coin_wallets').select('*').eq('client_id', userId).maybeSingle()
        if (!wallet.error) setBalance(wallet.data?.balance ?? 0)
        const owned = await supabase.from('inventory').select('*').eq('client_id', userId)
        if (!owned.error) setInventory(owned.data)
        throw new Error(result.error.message)
      }
      const receipt = result.data as PurchaseState
      setBalance(receipt.balance)
      setInventory(rows => [...rows.filter(row => row.item_id !== receipt.item_id), { client_id: userId!, item_id: receipt.item_id, placed: false }])
      setView('inventory'); setNotice(copy.shop.bought)
    } catch { setError(copy.shop.error) }
    finally { setSaving(false) }
  }

  function startEditing() {
    if (!selectedItem || !selectedInventory || saving) return
    setError(null)
    setDraft({ itemId: selectedItem.id, placement: resolvePlacement({ ...selectedItem, placement: selectedInventory.placement }) })
    scene.current?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' })
  }

  async function savePosition() {
    if (!draft || saving) return
    const { itemId, placement } = draft
    setSaving(true); setError(null)
    try {
      const result = await supabase.rpc('set_room_placement', { p_item: itemId, p_placement: placement })
      if (result.error) throw new Error(result.error.message)
      setInventory(rows => rows.map(row => row.item_id === itemId ? { ...row, placed: true, placement } : row))
      setDraft(null)
    } catch { setError(copy.habitat.placementError) }
    finally { setSaving(false) }
  }

  function adjust(horizontal: number, vertical: number) {
    if (draft && draftItem && !saving) setDraft({ ...draft, placement: nudgePlacement(draftItem, draft.placement, horizontal, vertical) })
  }

  async function togglePlacement() {
    if (!selectedItem || !selectedInventory || saving) return
    const itemId = selectedItem.id, next = false
    setSaving(true); setError(null)
    try {
      const { error } = await supabase.rpc('set_room_item', { p_item: itemId, p_placed: next })
      if (error) throw new Error(error.message)
      setInventory(rows => rows.map(row => row.item_id === itemId ? { ...row, placed: next } : row))
    } catch { setError(copy.habitat.placementError) }
    finally { setSaving(false) }
  }

  if (!pet || loading) return <p className="text-sm text-muted">{copy.habitat.roomLoading}</p>

  return (
    <div className="space-y-5">
      <header className="flex items-end justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-leaf-dark">{copy.habitat.roomGuide}</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">{copy.habitat.roomTitle(pet.name)}</h1>
        </div>
        <span className="shrink-0 rounded-full bg-white px-3 py-1.5 text-xs text-muted">{copy.habitat.placedCount(preview ? 3 : placed.length)}</span>
      </header>
      {isLocalDemo && !isPresentation && <div className="space-y-2">
        <button onClick={() => { setPreview(!preview); setDraft(null); setSelected(null) }} className="rounded-xl border border-line bg-white px-4 py-3 text-sm font-semibold text-leaf-dark">{preview ? copy.roomDemo.close : copy.roomDemo.open}</button>
      </div>}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <div className="min-w-0 space-y-3 lg:sticky lg:top-5">
      <div ref={scene} className="space-y-2">
        {preview && <h2 className="text-sm font-semibold text-leaf-dark">{copy.roomDemo.title}</h2>}
        <PetHabitat key={preview ? 'preview' : 'owned'} pet={preview ? { ...pet, name: copy.demo.petName, xp: 560, stage: 4 } : pet} variant="room"
          items={preview ? items.filter(item => item.slot !== 'accessory' || ['cap', 'frame', 'phone', 'loafers'].includes(item.id)) : visibleItems} selectedItem={preview ? null : selected} editingItem={preview ? null : editingItem}
          onPlacementChange={placement => { if (!saving) setDraft(current => current ? { ...current, placement } : null) }} />
        {draft && draftItem && <div className="space-y-3 rounded-2xl border border-line bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm font-semibold">{draftItem.name}</span>
            {wallItem(draftItem) ? <div className="flex gap-2">
              {(['left', 'back'] as const).map(surface => <button key={surface} disabled={saving} aria-pressed={draft.placement.surface === surface}
                onClick={() => setDraft({ ...draft, placement: clampPlacement(draftItem, { ...draft.placement, surface }) })}
                className="rounded-lg border border-line px-3 py-2 text-xs aria-pressed:bg-leaf/20">{surface === 'left' ? copy.habitat.leftWall : copy.habitat.backWall}</button>)}
            </div> : <button disabled={saving} onClick={() => setDraft({ ...draft, placement: clampPlacement(draftItem, { ...draft.placement, rotation: draft.placement.rotation + 90 }) })}
              className="rounded-lg border border-line px-3 py-2 text-xs">{copy.habitat.rotate}</button>}
          </div>
          <div role="group" aria-label={copy.habitat.nudge} className="flex justify-center gap-2">
            {([[0, -1, '↑', copy.habitat.up], [-1, 0, '←', copy.habitat.left], [1, 0, '→', copy.habitat.right], [0, 1, '↓', copy.habitat.down]] as const).map(([x, y, arrow, label]) =>
              <button key={label} aria-label={label} disabled={saving} onClick={() => adjust(x, y)} className="h-10 w-12 rounded-lg border border-line text-lg">{arrow}</button>)}
          </div>
          <div className="flex gap-2">
            <button disabled={saving} onClick={() => setDraft(null)} className="rounded-xl border border-line px-4 py-3 text-sm">{copy.habitat.cancel}</button>
            <button disabled={saving} onClick={() => void savePosition()} className="flex-1 rounded-xl bg-leaf px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{saving ? copy.habitat.saving : copy.habitat.savePosition}</button>
          </div>
        </div>}
        {error && <p role="alert" className="text-sm text-warn">{error}</p>}
      </div>
      <p className="text-center text-xs text-muted">{preview ? copy.roomDemo.guide : placed.length ? copy.habitat.collectionGuide : copy.habitat.noPlaced}</p>
      </div>
      {preview ? <section className="space-y-3 rounded-2xl border border-line bg-white p-4">
        <h2 className="font-semibold">{copy.roomDemo.try}</h2>
        <p className="text-sm leading-relaxed text-muted">{copy.roomDemo.interact}</p>
        <button onClick={() => setPreview(false)} className="w-full rounded-xl bg-leaf px-4 py-3 font-semibold text-white">{copy.roomDemo.close}</button>
      </section> : <section className="min-w-0 space-y-4 rounded-2xl border border-line bg-white p-4">
        <div className="flex items-center justify-between">
          <h2 className="font-semibold">{view === 'shop' ? copy.shop.title : copy.habitat.collection}</h2>
          <span className="rounded-full bg-leaf/10 px-3 py-2 text-sm font-semibold text-leaf-dark">{copy.shop.balance(balance)}</span>
        </div>
        <div className="flex gap-2" role="group" aria-label={copy.shop.title}>
          {(['inventory', 'shop'] as const).map(tab => <button key={tab} disabled={saving} aria-pressed={view === tab}
            onClick={() => { setView(tab); setSelected(null); setDraft(null); setNotice(null) }}
            className="flex-1 rounded-xl border border-line px-3 py-2 text-sm aria-pressed:bg-leaf/10 aria-pressed:text-leaf-dark">{tab === 'shop' ? copy.shop.title : copy.shop.inventory}</button>)}
        </div>
        <p className="text-xs leading-relaxed text-muted">{copy.shop.guide}</p>
        <div className="flex gap-2" role="group" aria-label={copy.shop.wearables}>
          {(['all','furniture','wearables'] as const).map(tab=><button key={tab} disabled={saving} aria-pressed={category===tab}
            onClick={()=>{setCategory(tab);setSelected(null);setDraft(null)}} className="rounded-full border border-line px-3 py-2 text-xs aria-pressed:bg-leaf/10 aria-pressed:text-leaf-dark">{copy.shop[tab]}</button>)}
        </div>
        {category==='wearables' && <p className="text-xs text-muted">{copy.shop.wearGuide}</p>}
        {notice && <p role="status" className="text-sm text-leaf-dark">{notice}</p>}
        {!displayed.length && <div className="space-y-3"><p className="text-xs leading-relaxed text-muted">{category==='all' ? copy.shop.empty : copy.shop.noCategory}</p>
          <button onClick={() => setView('shop')} className="rounded-xl bg-leaf px-4 py-2 text-sm text-white">{copy.shop.goShop}</button></div>}
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 lg:grid-cols-3">
          {displayed.map(item => {
            const owned = inventory.find(row => row.item_id === item.id)
            const status = !owned ? copy.shop.price(item.price) : owned.equipped ? copy.shop.equipped : owned.placed ? copy.habitat.placed : copy.habitat.stored
            return <button key={item.id} aria-pressed={selected === item.id}
              aria-label={`${item.name} · ${status}`}
              disabled={saving} onClick={() => { setSelected(item.id); setDraft(null) }}
              className={`flex min-h-28 flex-col items-center justify-center gap-1.5 rounded-xl border p-2 text-center text-xs ${selected === item.id ? 'border-leaf bg-leaf/10' : 'border-line bg-paper/60'}`}>
              <img src={`/items/${item.image}`} alt="" width={44} height={44} className="h-11 w-11" />
              <span className="font-medium">{item.name}</span>
              {item.wear_slot && <span className="text-[10px] text-muted">{copy.shop.bodySlots[item.wear_slot]}</span>}
              <span className={`text-[10px] ${owned?.placed ? 'text-leaf-dark' : 'text-muted'}`}>{status}</span>
            </button>
          })}
        </div>
        {selectedItem && <div className="space-y-3 rounded-xl bg-paper p-4">
          <div>
            <h3 className="font-semibold">{selectedItem.name}</h3>
            <p className="mt-1 text-xs text-muted">{selectedInventory ? copy.shop.owned : copy.shop.price(selectedItem.price)}</p>
            {selectedItem.wear_slot && <p className="mt-1 text-xs text-muted">{copy.shop.bodySlots[selectedItem.wear_slot]} · {copy.shop.wearGuide}</p>}
          </div>
          {selectedInventory && selectedItem.slot === 'accessory' ? <>
            <p className="text-xs text-muted">{copy.shop.equipHint}</p>
            <button disabled={saving} onClick={() => void toggleAccessory()} className="w-full rounded-xl bg-leaf px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{selectedInventory.equipped ? copy.shop.unequip : copy.shop.equip}</button>
          </> : selectedInventory ? <><button disabled={saving || !!draft} onClick={startEditing}
            className="w-full rounded-xl bg-leaf px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">
            {selectedInventory.placed ? copy.habitat.edit : copy.habitat.place}
          </button>
          {selectedInventory.placed && <button disabled={saving || !!draft} onClick={() => void togglePlacement()} className="w-full rounded-xl border border-line px-4 py-3 text-sm disabled:opacity-40">{copy.habitat.remove}</button>}</> : <>
            <button disabled={saving || balance < selectedItem.price} onClick={() => void purchase()}
              className="w-full rounded-xl bg-leaf px-4 py-3 text-sm font-semibold text-white disabled:opacity-40">{saving ? copy.shop.buying : copy.shop.buy(selectedItem.price)}</button>
            {balance < selectedItem.price && <><p className="text-xs text-muted">{copy.shop.shortage(selectedItem.price - balance)}</p>
              <Link to="/missions" className="block text-sm text-leaf-dark underline">{copy.habitat.mission}</Link></>}
          </>}
        </div>}
      </section>}
      </div>
    </div>
  )
}
