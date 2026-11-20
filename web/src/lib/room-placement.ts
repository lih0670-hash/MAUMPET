import type { Item, RoomPlacement } from './types'

export type SceneItem = Item & { placement?: RoomPlacement | null }
export const wallItem = (item: Item) => ['wall', 'shelf', 'window'].includes(item.slot)
const snap = (value: number) => Number((Math.round(value / .05) * .05).toFixed(2))
const limit = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

export function defaultPlacement(item: Item): RoomPlacement {
  const values: Record<string, RoomPlacement> = {
    bed: { surface: 'floor', x: 1.6, y: 0, z: .85, rotation: 0 },
    desk: { surface: 'floor', x: -2.05, y: 0, z: -.72, rotation: 0 },
    floor: { surface: 'floor', x: -1.27, y: .11, z: 1.15, rotation: 0 },
    sofa: { surface: 'floor', x: 1.18, y: 0, z: -1.42, rotation: 0 },
    table: { surface: 'floor', x: 1.65, y: 0, z: .55, rotation: 0 },
    wall: { surface: 'left', x: -2.935, y: 1.82, z: -.28, rotation: 90 },
    shelf: { surface: 'back', x: 1.8, y: 1.76, z: -2.42, rotation: 0 },
    window: { surface: 'back', x: -.47, y: 0, z: -2.5, rotation: 0 },
  }
  return { ...(values[item.slot] ?? values.desk) }
}

// 서버에서도 같은 범위를 확인한다. 벽 소품은 벽에, 가구는 바닥에 머문다.
export function clampPlacement(item: Item, input: RoomPlacement, snapToGrid = true): RoomPlacement {
  const point = snapToGrid ? snap : (value: number) => value
  if (!wallItem(item)) {
    const rotation = ((Math.round(input.rotation / 90) % 4) + 4) % 4 * 90
    const sizes: Record<string, [number, number]> = { bed: [.9, 1.42], desk: [.64, .48], sofa: [.85, .49], table: [.5, .38], floor: [.3, .32] }
    const [width, depth] = sizes[item.slot] ?? [.64, .48]
    const [halfX, halfZ] = rotation % 180 ? [depth, width] : [width, depth]
    return { surface: 'floor', x: limit(point(input.x), -2.9 + halfX, 2.9 - halfX),
      y: item.slot === 'floor' ? .11 : 0, z: limit(point(input.z), -2.4 + halfZ, 2.45 - halfZ), rotation }
  }
  const surface = input.surface === 'left' ? 'left' : 'back'
  const width = item.slot === 'window' ? .75 : item.slot === 'shelf' ? .48 : .34
  const [minY, maxY] = item.slot === 'window' ? [-.85, .25] : item.slot === 'shelf' ? [.65, 2.25] : [.5, 2.55]
  return { surface,
    x: surface === 'left' ? item.slot === 'shelf' ? -2.86 : -2.935 : limit(point(input.x), -2.85 + width, 2.9 - width),
    y: limit(point(input.y), minY, maxY),
    z: surface === 'back' ? item.slot === 'shelf' ? -2.42 : -2.5 : limit(point(input.z), -2.3 + width, 2.45 - width),
    rotation: surface === 'left' ? 90 : 0,
  }
}

export function validPlacement(item: Item, value: unknown): value is RoomPlacement {
  if (item.slot === 'accessory') return false
  if (!value || typeof value !== 'object') return false
  const p = value as Record<string, unknown>
  if (!['floor', 'left', 'back'].includes(String(p.surface)) ||
    !['x', 'y', 'z', 'rotation'].every(key => typeof p[key] === 'number' && Number.isFinite(p[key]))) return false
  const input = value as RoomPlacement
  const normalized = clampPlacement(item, input, false)
  return normalized.surface === input.surface && ['x', 'y', 'z', 'rotation'].every(key =>
    Math.abs(normalized[key as 'x' | 'y' | 'z' | 'rotation'] - input[key as 'x' | 'y' | 'z' | 'rotation']) < .00001)
}

export function resolvePlacement(item: SceneItem): RoomPlacement {
  return validPlacement(item, item.placement) ? { ...item.placement } : defaultPlacement(item)
}

export function nudgePlacement(item: Item, placement: RoomPlacement, horizontal: number, vertical: number): RoomPlacement {
  const next = { ...placement }
  if (next.surface === 'floor') { next.x += horizontal * .15; next.z += vertical * .15 }
  else { if (next.surface === 'left') next.z += horizontal * .15; else next.x += horizontal * .15; next.y -= vertical * .15 }
  return clampPlacement(item, next)
}
