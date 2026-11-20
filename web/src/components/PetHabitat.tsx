import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react'
import { copy } from '../copy'
import type { Pet as PetData, RoomPlacement } from '../lib/types'
import { wallItem, type SceneItem } from '../lib/room-placement'
import type { HabitatController } from '../lib/pet-scene'
import Pet from './Pet'

const NO_ITEMS: SceneItem[] = []

interface Props {
  pet: PetData
  variant?: 'home' | 'room'
  items?: SceneItem[]
  selectedItem?: string | null
  editingItem?: SceneItem | null
  onPlacementChange?: (placement: RoomPlacement) => void
}

export default function PetHabitat({ pet, variant = 'home', items = NO_ITEMS, selectedItem = null, editingItem = null, onPlacementChange }: Props) {
  const mount = useRef<HTMLDivElement>(null)
  const controller = useRef<HabitatController | null>(null)
  const [ready, setReady] = useState(false)
  const [fallback, setFallback] = useState(false)
  const [reaction, setReaction] = useState<string | null>(null)
  const [activity, setActivity] = useState<'rest' | 'read' | 'sleep' | null>(null)
  const resting=activity==='rest', reading=activity==='read', sleeping=activity==='sleep'
  const [tapCount, setTapCount] = useState(0)
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const dragging = useRef<number | null>(null)
  const itemKey = items.map(item => `${item.id}:${item.slot}`).join(',')
  const itemRef = useRef(items)
  itemRef.current = items

  useEffect(() => {
    let cancelled = false
    let dispose: (() => void) | undefined
    setReady(false); setFallback(false); setActivity(null); setReaction(null)
    void import('../lib/pet-scene').then(({ createHabitat }) => {
      if (cancelled || !mount.current) return
      const instance = createHabitat(mount.current, {
        stage: pet.stage, variant, items: itemRef.current,
        onContextLost: () => { if (!cancelled) { setFallback(true); setReady(true); setActivity(null) } },
      })
      controller.current = instance
      dispose = () => instance.dispose()
      setReady(true)
    }).catch(() => { if (!cancelled) { setFallback(true); setReady(true) } })
    return () => { cancelled = true; controller.current = null; dispose?.() }
  }, [pet.stage, variant, itemKey])

  useEffect(() => { controller.current?.select(selectedItem) }, [selectedItem, ready])
  useEffect(() => { controller.current?.setPlacements(items) }, [items, ready])
  useEffect(() => {
    controller.current?.editing(editingItem?.id ?? null)
    if (editingItem) {setReaction(null);setActivity(null)}
  }, [editingItem, ready])
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

  function showReaction(message: string) {
    setReaction(message)
    if (toastTimer.current) clearTimeout(toastTimer.current)
    toastTimer.current = setTimeout(() => setReaction(null), 2400)
  }

  function activityMessage(mode: 'rest' | 'read' | 'sleep', beginning: boolean) {
    return mode==='sleep' ? beginning ? copy.habitat.sleeping : copy.habitat.bedWaking : mode==='read' ? beginning ? copy.habitat.reading : copy.habitat.readFinished : beginning ? copy.habitat.resting : copy.habitat.waking
  }
  function furnitureAction(mode: 'rest' | 'read' | 'sleep') {
    if(!ready || fallback || editingItem)return
    const next=controller.current?.[mode]() ?? false
    setActivity(next ? mode : null); showReaction(activityMessage(mode,next))
  }

  function touch(event: MouseEvent<HTMLButtonElement>) {
    if (!ready || editingItem) return
    if(event.detail>0) {
      const action=controller.current?.interact(event.clientX,event.clientY)
      if(action) {setActivity(action==='wake' ? null : action);showReaction(action==='wake' ? activityMessage(activity ?? 'rest',false) : activityMessage(action,true));return}
    }
    if(activity) {if(event.detail===0)furnitureAction(activity);return}
    const next = tapCount % copy.habitat.reactions.length
    controller.current?.react(next)
    setTapCount(value => value + 1); showReaction(copy.habitat.reactions[next])
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!editingItem || !ready) return
    const position = controller.current?.pick(event.clientX, event.clientY, editingItem)
    if (position) onPlacementChange?.(position)
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>) {
    if (!editingItem || !ready || !event.isPrimary || event.button !== 0) return
    dragging.current = event.pointerId
    event.currentTarget.setPointerCapture(event.pointerId)
    move(event)
  }

  return (
    <div className="habitat relative overflow-hidden rounded-3xl border border-line/60">
      <button type="button" onClick={touch} disabled={!ready}
        aria-label={editingItem ? copy.habitat.moveCanvas(editingItem.name) : sleeping ? copy.habitat.bedWakeLabel(pet.name) : reading ? copy.habitat.stopReadingLabel(pet.name) : resting ? copy.habitat.wakeLabel(pet.name) : copy.habitat.touchLabel(pet.name)}
        onPointerDown={pointerDown}
        onPointerMove={event => { if (dragging.current === event.pointerId) move(event) }}
        onPointerUp={event => {
          if (dragging.current !== event.pointerId) return
          move(event); dragging.current = null
          if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onPointerCancel={() => { dragging.current = null }}
        style={editingItem ? { touchAction: 'none' } : undefined}
        className={`habitat-touch relative block w-full text-left disabled:cursor-wait ${editingItem ? 'cursor-crosshair' : ''}`}>
        <div ref={mount} aria-hidden="true" data-variant={variant} className={`habitat-stage ${fallback ? 'invisible' : ''}`} />
        {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-muted">{copy.habitat.loading}</div>}
        {fallback && <div className="absolute inset-0 flex items-center justify-center" role="img" aria-label={copy.habitat.petLabel(pet.name, pet.stage)}>
          <div className="relative"><Pet key={tapCount} stage={pet.stage} happy={reaction !== null} />
            {items.filter(item=>item.wear_slot==='eyes').map(item=><img key={item.id} src={`/items/${item.image}`} alt={item.name} className="pointer-events-none absolute left-1/2 top-[39%] w-[42%] -translate-x-1/2" />)}
            {items.filter(item=>item.wear_slot==='hat').map(item=><img key={item.id} src={`/items/${item.image}`} alt={item.name} className="pointer-events-none absolute left-1/2 top-[7%] w-[53%] -translate-x-1/2" />)}
            {items.filter(item=>item.wear_slot==='body').map(item=><img key={item.id} src={`/items/${item.image}`} alt={item.name} className="pointer-events-none absolute left-1/2 top-[54%] w-[45%] -translate-x-1/2" />)}
            {items.filter(item=>item.wear_slot==='lower').map(item=><img key={item.id} src={`/items/${item.image}`} alt={item.name} className="pointer-events-none absolute left-1/2 top-[76%] w-[48%] -translate-x-1/2" />)}
          </div>
        </div>}
        <span className={`pointer-events-none absolute left-1/2 -translate-x-1/2 rounded-full border border-white/80 bg-white/90 px-4 py-2 text-center text-xs text-leaf-dark shadow-sm ${editingItem ? 'top-4 w-[90%]' : 'bottom-4 whitespace-nowrap'}`}>
          {!editingItem && <span aria-hidden="true" className="mr-1.5">♡</span>}
          {editingItem ? wallItem(editingItem) ? copy.habitat.wallHint : copy.habitat.floorHint : sleeping ? copy.habitat.bedHint : reading ? copy.habitat.readHint : resting ? copy.habitat.restHint : variant==='room' && items.some(item=>item.slot==='bed') && !fallback ? copy.habitat.bedGuide : variant==='room' && items.some(item=>item.slot==='desk') && !fallback ? items.some(item=>item.slot==='sofa') ? copy.habitat.furnitureHint : copy.habitat.deskHint : variant==='room' && items.some(item=>item.slot==='sofa') && !fallback ? copy.habitat.sofaHint : copy.habitat.touch}
        </span>
      </button>
      {variant==='room' && !editingItem && !fallback && <div className="absolute right-3 top-3 flex max-w-[calc(100%-1.5rem)] flex-wrap justify-end gap-1.5">
        {items.some(item=>item.slot==='sofa') && <button type="button" disabled={!ready} onClick={()=>furnitureAction('rest')}
          className="rounded-full border border-line bg-white/95 px-3 py-2 text-xs text-leaf-dark shadow-sm disabled:opacity-40">{resting ? copy.habitat.wake : copy.habitat.rest}</button>}
        {items.some(item=>item.slot==='desk') && <button type="button" disabled={!ready} onClick={()=>furnitureAction('read')}
          className="rounded-full border border-line bg-white/95 px-3 py-2 text-xs text-leaf-dark shadow-sm disabled:opacity-40">{reading ? copy.habitat.stopReading : copy.habitat.read}</button>}
        {items.some(item=>item.slot==='bed') && <button type="button" disabled={!ready} onClick={()=>furnitureAction('sleep')}
          className="rounded-full border border-line bg-white/95 px-3 py-2 text-xs text-leaf-dark shadow-sm disabled:opacity-40">{sleeping ? copy.habitat.bedWake : copy.habitat.sleep}</button>}
      </div>}
      {reaction !== null && <div key={tapCount} role="status" className={`habitat-message pointer-events-none absolute inset-x-4 ${variant==='room' ? items.some(item=>item.slot==='bed') ? 'top-24' : 'top-16' : 'top-5'} text-center`}>
        <span className="inline-block rounded-2xl bg-white/95 px-4 py-2.5 text-sm font-medium text-leaf-dark shadow-sm">{reaction}</span>
      </div>}
    </div>
  )
}
