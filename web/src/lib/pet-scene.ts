import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import type { PetStage, RoomPlacement } from './types'
import { clampPlacement, resolvePlacement, wallItem, type SceneItem } from './room-placement'

export interface HabitatController {
  react(kind: number): void
  interact(clientX: number, clientY: number): 'rest' | 'read' | 'sleep' | 'wake' | null
  rest(): boolean
  read(): boolean
  sleep(): boolean
  select(itemId: string | null): void
  setPlacements(items: SceneItem[]): void
  editing(itemId: string | null): void
  pick(clientX: number, clientY: number, item: SceneItem): RoomPlacement | null
  dispose(): void
}

interface Options {
  stage: PetStage
  variant: 'home' | 'room'
  items: SceneItem[]
  onContextLost: () => void
}

// 모델·조명·터치 애니메이션만 담당한다. 기록·보상·DB 접근은 하지 않는다.
export function createHabitat(host: HTMLElement, options: Options): HabitatController {
  const styles = getComputedStyle(host)
  const color = (token: string) => styles.getPropertyValue(`--color-${token}`).trim()
  const palette = {
    cream: color('pet-cream'), blush: color('pet-blush'), leaf: color('leaf'), dark: color('leaf-dark'),
    ink: color('ink'), wall: color('room-wall'), side: color('room-wall-side'), wood: color('room-wood'),
    paleWood: color('room-wood-light'), sky: color('room-sky'), gold: color('room-gold'),
    mint: color('room-mint'), white: color('room-white'), ground: color('room-ground'),
  }
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'low-power' })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.03
  host.appendChild(renderer.domElement)
  const scene = new THREE.Scene()
  const camera = new THREE.OrthographicCamera(-3, 3, 3, -3, .1, 60)
  const room = options.variant === 'room'
  camera.position.set(room ? 6.8 : 3.2, room ? 5.6 : 2.8, room ? 8 : 7)
  camera.lookAt(0, room ? 1 : .82, 0)

  const geometry = new Set<THREE.BufferGeometry>()
  const materials = new Map<string, THREE.MeshStandardMaterial>()
  const material = (hex: string) => {
    let value = materials.get(hex)
    if (!value) { value = new THREE.MeshStandardMaterial({ color: hex, roughness: .78, metalness: 0 }); materials.set(hex, value) }
    return value
  }
  function mesh(parent: THREE.Object3D, shape: THREE.BufferGeometry, hex: string, x = 0, y = 0, z = 0) {
    geometry.add(shape)
    const object = new THREE.Mesh(shape, material(hex))
    object.position.set(x, y, z); object.castShadow = true; object.receiveShadow = true
    parent.add(object)
    return object
  }
  function box(parent: THREE.Object3D, w: number, h: number, d: number, hex: string, x = 0, y = 0, z = 0, radius = .06) {
    return mesh(parent, new RoundedBoxGeometry(w, h, d, 2, Math.min(radius, w / 3, h / 3, d / 3)), hex, x, y, z)
  }
  function ball(parent: THREE.Object3D, size: [number, number, number], hex: string, x = 0, y = 0, z = 0) {
    const object = mesh(parent, new THREE.SphereGeometry(1, 28, 20), hex, x, y, z)
    object.scale.set(...size)
    return object
  }
  function cylinder(parent: THREE.Object3D, top: number, bottom: number, h: number, hex: string, x = 0, y = 0, z = 0) {
    return mesh(parent, new THREE.CylinderGeometry(top, bottom, h, 32), hex, x, y, z)
  }
  function group(parent: THREE.Object3D, x = 0, y = 0, z = 0) {
    const value = new THREE.Group(); value.position.set(x, y, z); parent.add(value); return value
  }
  function curve(parent: THREE.Object3D, points: THREE.Vector3[], hex: string, radius = .015) {
    return mesh(parent, new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 20, radius, 7, false), hex)
  }
  function star(parent: THREE.Object3D, radius: number, hex: string, x: number, y: number, z: number) {
    const shape = new THREE.Shape()
    for (let i = 0; i < 10; i++) {
      const angle = Math.PI / 2 + i * Math.PI / 5, r = radius * (i % 2 ? .46 : 1)
      if (!i) shape.moveTo(Math.cos(angle) * r, Math.sin(angle) * r)
      else shape.lineTo(Math.cos(angle) * r, Math.sin(angle) * r)
    }
    shape.closePath()
    return mesh(parent, new THREE.ExtrudeGeometry(shape, { depth: .045, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: .018, bevelThickness: .018 }), hex, x, y, z)
  }

  scene.add(new THREE.HemisphereLight(palette.white, palette.ground, 1.6))
  const sunlight = new THREE.DirectionalLight(palette.white, 2.5)
  sunlight.position.set(-3.5, 7, 5)
  sunlight.castShadow = true
  sunlight.shadow.mapSize.set(1024, 1024)
  sunlight.shadow.camera.left = -5; sunlight.shadow.camera.right = 5
  sunlight.shadow.camera.top = 5; sunlight.shadow.camera.bottom = -5
  sunlight.shadow.normalBias = .035; sunlight.shadow.bias = -.00015
  scene.add(sunlight)
  const fill = new THREE.DirectionalLight(palette.sky, .65)
  fill.position.set(4, 3, -3); scene.add(fill)

  const pet = group(scene, 0, 0, room ? .65 : .05)
  pet.rotation.order='YXZ'
  const facing = room ? .45 : .35
  pet.rotation.y = facing
  const body = group(pet)
  const growth = 1 + Math.min(options.stage - 1, 3) * .035
  body.scale.setScalar(growth)
  // 큰 얼굴 아래에 작은 몸통을 연결해 옷이 배를 두르는 띠처럼 보이지 않게 한다.
  ball(body, [.42, .34, .37], palette.cream, 0, .35, -.015)
  ball(body, [.58, .58, .51], palette.cream, 0, .87, 0)
  const feet=[group(body,-.27,0,0),group(body,.27,0,0)]
  for(const foot of feet)ball(foot,[.23,.12,.28],palette.cream,0,.12,.22)
  const leftArm = group(body, -.46, .48, .015), rightArm = group(body, .46, .48, .015)
  ball(leftArm, [.12, .23, .15], palette.cream, 0, -.1, 0)
  ball(rightArm, [.12, .23, .15], palette.cream, 0, -.1, 0)
  const eyes: THREE.Group[]=[]
  for (const x of [-.205, .205]) {
    const eye=group(body,x,.82,.523); eyes.push(eye)
    ball(eye, [.046, .065, .035], palette.ink)
    ball(eye, [.012, .016, .011], palette.white, -.012, .023, .03)
  }
  ball(body, [.105, .055, .018], palette.blush, -.365, .635, .448)
  ball(body, [.105, .055, .018], palette.blush, .365, .635, .448)
  curve(body, [new THREE.Vector3(-.1, .65, .557), new THREE.Vector3(0, .595, .573), new THREE.Vector3(.1, .65, .557)], palette.ink, .018)
  const sprout = group(body, 0, 1.33, 0)
  curve(sprout, [new THREE.Vector3(0, 0, 0), new THREE.Vector3(.015, .2, 0), new THREE.Vector3(0, .35, 0)], palette.dark, .025)
  const leafA = ball(sprout, [.14, .29, .065], palette.leaf, -.12, .23, 0)
  leafA.rotation.z = .65; leafA.rotation.y = -.25
  if (options.stage >= 2) {
    const leafB = ball(sprout, [.15, .3, .065], palette.mint, .16, .25, .01)
    leafB.rotation.z = -.7; leafB.rotation.y = .3
  }
  if (options.stage >= 3) {
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 2 / 5
      ball(sprout, [.09, .09, .055], options.stage >= 8 ? palette.gold : palette.blush, Math.cos(a) * .105, .46 + Math.sin(a) * .105, .08)
    }
    ball(sprout, [.065, .065, .04], palette.gold, 0, .46, .125)
  }
  if(options.stage >= 4) {
    curve(sprout,[new THREE.Vector3(0,.15,0),new THREE.Vector3(-.2,.25,0),new THREE.Vector3(-.3,.35,0)],palette.dark,.018)
    ball(sprout,[.065,.085,.05],palette.blush,-.3,.37,.02)
    if(options.stage >= 5)for(let i=0;i<5;i++) {
      const a=i*Math.PI*2/5
      ball(sprout,[.055,.055,.04],palette.white,-.3+Math.cos(a)*.075,.37+Math.sin(a)*.075,.04)
    }
    if(options.stage >= 6)ball(sprout,[.12,.19,.045],palette.mint,.25,.16,-.01).rotation.z=-.8
    if(options.stage >= 7) {
      curve(sprout,[new THREE.Vector3(0,.15,0),new THREE.Vector3(.22,.27,0),new THREE.Vector3(.32,.37,0)],palette.dark,.018)
      for(let i=0;i<5;i++) {
        const a=i*Math.PI*2/5
        ball(sprout,[.055,.055,.04],palette.blush,.32+Math.cos(a)*.075,.39+Math.sin(a)*.075,.04)
      }
      ball(sprout,[.045,.045,.035],palette.gold,.32,.39,.07)
    }
    if(options.stage >= 9)for(const x of [-.19,.18])ball(sprout,[.04,.06,.035],palette.gold,x,.6,.035)
    if(options.stage >= 10)star(sprout,.08,palette.gold,0,.66,.07)
  }

  const itemGroups = new Map<string, THREE.Group>()
  const deskBooks = new Map<string, THREE.Group>()
  const readingBook=group(scene)
  readingBook.visible=false
  const turningPage=group(readingBook,0,.045,0)
  if(room) {
    for(const side of [-1,1]) {
      const half=group(readingBook,0,0,0)
      half.rotation.z=side*-.07
      box(half,.34,.035,.46,palette.leaf,side*.17,0,0,.02)
      box(half,.31,.025,.43,palette.white,side*.165,.027,0,.01)
      for(let line=0;line<5;line++)box(half,.22,.004,.009,palette.paleWood,side*.165,.043,-.14+line*.065,.002)
    }
    box(turningPage,.3,.007,.41,palette.cream,.15,0,0,.007)
  }
  // 얼굴에 붙인 소품은 펫의 성장·점프·회전을 함께 따라간다.
  const eyewear=options.items.find(item=>item.wear_slot==='eyes')
  if (eyewear) {
    const glasses=group(body,0,.825,.55)
    const round=eyewear.id==='phone'
    for(const x of [-.205,.205]) {
      if(round) {
        ball(glasses,[.18,.18,.038],palette.gold,x,0,0)
        ball(glasses,[.142,.142,.02],palette.ink,x,0,.033)
      } else {
        box(glasses,.355,.215,.055,palette.ink,x,0,0,.075)
        box(glasses,.275,.145,.018,palette.dark,x,0,.034,.05)
      }
      box(glasses,.09,.022,.012,palette.sky,x-.06,.042,.047,.008)
    }
    box(glasses,.1,.035,.045,palette.ink,0,.015,0,.015)
    for(const x of [-.42,.42])box(glasses,.035,.035,.22,palette.ink,x,.02,-.09,.015)
  }
  const outfit=options.items.find(item=>item.wear_slot==='body')
  if(outfit) {
    const fabric=outfit.id==='hoodie' ? palette.blush : outfit.id==='shirt_stripe' ? palette.cream : palette.leaf
    // 작은 몸통에 맞춘 둥근 옷. 얼굴 아래에 목선이 있고 소매는 팔과 함께 움직인다.
    mesh(body,new THREE.SphereGeometry(1,28,20,0,Math.PI*2,.55,2.4),fabric,0,.35,-.015).scale.set(.45,.35,.405)
    for(const arm of [leftArm,rightArm])ball(arm,[.134,.12,.16],fabric,0,-.025,0)
    if(outfit.id==='shirt_stripe') {
      for(const y of [.25,.37])curve(body,[new THREE.Vector3(-.3,y,.28),new THREE.Vector3(0,y,.39),new THREE.Vector3(.3,y,.28)],palette.sky,.019)
    } else if(outfit.id==='hoodie') {
      mesh(body,new THREE.TorusGeometry(.24,.065,12,36),fabric,0,.53,-.21).rotation.x=Math.PI/2
      for(const x of [-.085,.085])box(body,.015,.1,.025,palette.white,x,.43,.38,.006)
      box(body,.23,.075,.03,palette.blush,0,.24,.375,.025)
      curve(body,[new THREE.Vector3(-.09,.29,.38),new THREE.Vector3(0,.28,.4),new THREE.Vector3(.09,.29,.38)],palette.white,.009)
    } else {
      curve(body,[new THREE.Vector3(0,.13,.3),new THREE.Vector3(0,.3,.398),new THREE.Vector3(0,.48,.36)],palette.white,.012)
      for(const y of [.24,.34,.43])ball(body,[.018,.018,.012],palette.gold,.05,y,.397)
      ball(body,[.07,.065,.02],palette.mint,.22,.28,.35)
    }
  }
  const footwear=options.items.find(item=>item.wear_slot==='lower')
  if(footwear)for(const foot of feet) {
    const boots=footwear.id==='boots',loafers=footwear.id==='loafers'
    const leather=boots ? palette.sky : loafers ? palette.paleWood : palette.blush
    ball(foot,[.245,.145,.295],leather,0,.115,.24)
    box(foot,.4,.065,.49,palette.white,0,.045,.255,.03)
    if(boots) {
      cylinder(foot,.19,.21,.19,leather,0,.25,.18)
      cylinder(foot,.2,.2,.045,palette.white,0,.345,.18)
    } else if(loafers) {
      box(foot,.29,.04,.06,palette.wood,0,.22,.36,.02)
      ball(foot,[.025,.025,.02],palette.gold,0,.247,.36)
    } else for(const z of [.3,.38,.46])box(foot,.17,.018,.025,palette.white,0,.23,z,.008)
  }
  const headwear=options.items.find(item=>item.wear_slot==='hat')
  if(headwear) {
    // 새싹 줄기는 모자 위로 남겨 펫의 성장 모습을 유지한다.
    const hat=group(body,0,1.25,0)
    if(headwear.id==='cap') {
      mesh(hat,new THREE.SphereGeometry(1,32,16,0,Math.PI*2,0,Math.PI/2),palette.sky).scale.set(.43,.3,.4)
      cylinder(hat,.405,.43,.045,palette.dark,0,.015,0)
      box(hat,.72,.055,.43,palette.sky,0,-.015,.37,.17)
      curve(hat,[new THREE.Vector3(0,.3,0),new THREE.Vector3(0,.2,.29),new THREE.Vector3(0,.03,.4)],palette.white,.009)
      ball(hat,[.075,.07,.018],palette.white,0,.12,.375)
      ball(hat,[.018,.035,.012],palette.leaf,0,.12,.397).rotation.z=-.4
    } else {
      cylinder(hat,.52,.54,.08,palette.wood,0,0,0)
      cylinder(hat,.34,.38,.23,palette.paleWood,0,.13,0)
      cylinder(hat,.385,.385,.055,palette.leaf,0,.05,0)
    }
  }
  if (room) {
    const interior = group(scene)
    box(interior, 6.2, .22, 5.3, palette.paleWood, 0, -.13, 0, .1)
    box(interior, 6.17, .04, 5.26, palette.wall, 0, .005, 0, .03)
    // 두 벽과 열린 앞면: 고정 카메라에서 모든 가구와 펫이 보이게 한다.
    box(interior, 6.16, 3, .12, palette.wall, 0, 1.48, -2.6, .035)
    box(interior, .12, 3, 5.25, palette.side, -3.04, 1.48, 0, .035)
    box(interior, 6.06, .10, .06, palette.paleWood, 0, .09, -2.51, .02)
    box(interior, .06, .1, 5.15, palette.paleWood, -2.95, .09, 0, .02)
    for (let i = 0; i < 10; i++) box(interior, .012, .008, 5.05, palette.paleWood, -2.5 + i * .55, .033, 0, .003)

    // 가구·장식은 획득 후 사용자가 배치한 아이템에만 포함된다.

    for (const item of options.items) {
      if (item.slot === 'accessory') continue
      const object = group(interior)
      itemGroups.set(item.id, object)
      switch (item.slot) {
        case 'bed':
          box(object,1.7,.2,2.7,palette.paleWood,0,.19,0,.08)
          for(const x of [-.66,.66])for(const z of [-1.08,1.08])box(object,.13,.28,.13,palette.wood,x,.13,z,.025)
          box(object,1.58,.22,2.5,palette.cream,0,.4,0,.12)
          box(object,1.74,.85,.12,palette.paleWood,0,.64,-1.32,.08)
          box(object,1.7,.3,.12,palette.paleWood,0,.35,1.32,.05)
          box(object,1.08,.16,.6,palette.white,0,.59,-.48,.14)
          box(object,1.59,.06,1.26,palette.mint,0,.54,.62,.07)
          box(object,1.58,.045,.12,palette.leaf,0,.58,.02,.025)
          break
        case 'desk':
          object.position.set(-2.05, 0, -.72); object.rotation.y = .1
          box(object, 1.12, .12, .8, palette.paleWood, 0, .83, 0, .06)
          for (const x of [-.42, .42]) for (const z of [-.28, .28]) box(object, .08, .76, .08, palette.wood, x, .4, z, .025)
          const closedBook=group(object);deskBooks.set(item.id,closedBook)
          box(closedBook, .43, .06, .5, palette.leaf, 0, .94, 0, .025)
          box(closedBook, .39, .035, .46, palette.white, .015, .985, 0, .01)
          box(closedBook, .43, .025, .5, palette.mint, 0, 1.014, 0, .01)
          box(closedBook, .035, .025, .36, palette.blush, .08, 1.03, .06, .005)
          break
        case 'sofa':
          object.position.set(1.18, 0, -1.42)
          box(object, 1.3, .35, .76, palette.mint, 0, .27, 0, .13)
          box(object, 1.34, .57, .18, palette.leaf, 0, .57, -.34, .09)
          box(object, 1.08, .14, .62, palette.side, 0, .47, .06, .07)
          for (const x of [-.69, .69]) box(object, .16, .45, .78, palette.leaf, x, .45, 0, .08)
          ball(object, [.29, .22, .16], palette.blush, .2, .68, -.07).rotation.z = -.18
          ball(object, [.025, .025, .012], palette.cream, .2, .68, .09)
          break
        case 'wall':
          object.position.set(-2.935, 1.82, -.28); object.rotation.y = Math.PI / 2
          box(object, .63, .69, .06, palette.wood, 0, 0, 0, .035)
          box(object, .52, .58, .035, palette.white, 0, 0, .04, .012)
          ball(object, [.13, .13, .015], palette.gold, .06, .07, .07)
          const hill = ball(object, [.24, .15, .018], palette.mint, -.04, -.17, .08)
          hill.rotation.z = .2
          break
        case 'shelf':
          object.position.set(1.8, 1.76, -2.42)
          box(object, .95, .1, .32, palette.paleWood, 0, -.1, 0, .025)
          for (const x of [-.33, .33]) box(object, .05, .2, .18, palette.wood, x, -.22, -.03, .015)
          box(object, .3, .075, .24, palette.wood, 0, 0, 0, .02)
          cylinder(object, .045, .065, .2, palette.gold, 0, .13, 0)
          mesh(object, new THREE.SphereGeometry(.17, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), palette.gold, 0, .23, 0).rotation.z = Math.PI
          for (const x of [-.18, .18]) mesh(object, new THREE.TorusGeometry(.09, .025, 8, 20), palette.gold, x, .23, 0)
          break
        case 'table':
          object.position.set(1.65, 0, .55)
          box(object, .86, .09, .62, palette.paleWood, 0, .49, 0, .14)
          for (const x of [-.27, .27]) box(object, .08, .44, .08, palette.wood, x, .23, 0, .025)
          const phone = group(object, 0, .58, 0); phone.rotation.x = -.25
          box(phone, .19, .035, .35, palette.ink, 0, 0, 0, .025)
          box(phone, .15, .012, .26, palette.sky, 0, .026, -.015, .01)
          break
        case 'window':
          object.position.set(-.47, 0, -2.5)
          box(object, 1.35, 1.2, .12, palette.white, 0, 1.9, 0, .08)
          box(object, 1.14, .98, .035, palette.sky, 0, 1.9, .08, .04)
          ball(object, [.14, .14, .025], palette.gold, -.24, 2.11, .11)
          box(object, .045, 1.02, .04, palette.white, 0, 1.9, .14, .01)
          box(object, 1.2, .045, .04, palette.white, 0, 1.88, .14, .01)
          box(object, 1.5, .07, .28, palette.paleWood, 0, 1.28, .07, .025)
          cylinder(object, .009, .009, .23, palette.wood, 0, 2.48, .16)
          star(object, .19, palette.gold, 0, 2.26, .16)
          break
        default:
          object.visible = false
      }
    }
  } else {
    cylinder(scene, 1.65, 1.7, .22, palette.side, 0, -.15, 0)
    cylinder(scene, 1.62, 1.62, .035, palette.ground, 0, -.023, 0)
    const carpet = cylinder(scene, .98, .98, .018, palette.white, 0, .005, .1)
    carpet.scale.z = .82
    for (const [x, z, s] of [[-1.25, .55, .19], [1.12, -.5, .14], [-1, -.9, .12]]) {
      ball(scene, [s, s * .55, s * .8], palette.paleWood, x, s * .22, z)
    }
    for (const [x, z] of [[-.95, -.7], [1.14, .3]]) {
      const sprig = group(scene, x, .02, z)
      ball(sprig, [.045, .15, .055], palette.leaf, -.03, .12, 0).rotation.z = .4
      ball(sprig, [.045, .13, .055], palette.mint, .04, .1, 0).rotation.z = -.4
    }
  }

  const sparkles = group(scene)
  const heart = new THREE.Shape()
  heart.moveTo(0, -.12)
  heart.bezierCurveTo(-.28, .04, -.17, .29, 0, .13)
  heart.bezierCurveTo(.17, .29, .28, .04, 0, -.12)
  for (let i = 0; i < 3; i++) {
    mesh(sparkles, new THREE.ExtrudeGeometry(heart, { depth: .025, bevelEnabled: true, bevelSize: .01, bevelThickness: .01, bevelSegments: 2, steps: 1 }), i % 2 ? palette.gold : palette.blush)
  }
  sparkles.visible = false

  const marker = mesh(scene, new THREE.RingGeometry(.68, .715, 48), palette.leaf)
  marker.visible = false; marker.castShadow = false; marker.receiveShadow = false
  let currentItems = options.items, editingId: string | null = null
  function updateMarker() {
    const item = currentItems.find(entry => entry.id === editingId)
    marker.visible = Boolean(item)
    if (!item) return
    const p = resolvePlacement(item)
    marker.rotation.set(p.surface === 'floor' ? -Math.PI / 2 : 0, p.surface === 'left' ? Math.PI / 2 : 0, 0)
    marker.position.set(p.x + (p.surface === 'left' ? .06 : 0),
      p.surface === 'floor' ? .055 : p.y + (item.slot === 'window' ? 1.9 : 0), p.z + (p.surface === 'back' ? .06 : 0))
  }
  function setPlacements(items: SceneItem[]) {
    currentItems = items
    for (const item of items) {
      const object = itemGroups.get(item.id)
      if (!object) continue
      const p = resolvePlacement(item)
      object.position.set(p.x, p.y, p.z); object.rotation.y = THREE.MathUtils.degToRad(p.rotation)
    }
    updateMarker()
  }
  const raycaster = new THREE.Raycaster()
  const standingPosition=new THREE.Vector3(0,0,room ? .65 : .05)
  let seatId: string | null=null, deskId: string | null=null, bedId: string | null=null, lyingBlend=0, restingBlend=0, restAt=-10
  interface RestLeg { from: THREE.Vector3; to: THREE.Vector3; duration: number; kind: 'walk' | 'climb'; fromFacing: number; toFacing: number; fromBlend: number; toBlend: number; fromLie: number; toLie: number }
  let restRoute: RestLeg[]=[]
  const directionDelta=(from: number,to: number)=>Math.atan2(Math.sin(to-from),Math.cos(to-from))
  const floorPoint=(point: THREE.Vector3)=>new THREE.Vector3(THREE.MathUtils.clamp(point.x,-2.45,2.45),0,THREE.MathUtils.clamp(point.z,-2.05,2.05))
  function sofaApproach(sofa: THREE.Group) {
    return floorPoint(sofa.localToWorld(new THREE.Vector3(0,0,1.2)))
  }
  const deskApproach=(desk: THREE.Group)=>floorPoint(desk.localToWorld(new THREE.Vector3(-.65,0,.95)))
  function bedApproach(bed: THREE.Group) {
    const candidates=[-1.5,1.5].map(x=>floorPoint(bed.localToWorld(new THREE.Vector3(x,0,.2))))
    const center=bed.getWorldPosition(new THREE.Vector3())
    candidates.sort((a,b)=>b.distanceToSquared(center)-a.distanceToSquared(center))
    return candidates[0]
  }
  const bedPose=(bed: THREE.Group)=>bed.localToWorld(new THREE.Vector3(0,.56+.51*growth*.68,.35))
  function deskFacing(desk: THREE.Group,position: THREE.Vector3) {
    const book=desk.localToWorld(new THREE.Vector3(.12,.94,0))
    return Math.atan2(book.x-position.x,book.z-position.z)
  }
  // 뒤쪽에서 출발하면 소파 측면을 돌아 앞에 도착한다. 높이는 바닥에서 유지한다.
  function floorRoute(from: THREE.Vector3,to: THREE.Vector3,sofa: THREE.Group): THREE.Vector3[] {
    if(currentItems.some(item=>item.slot==='bed' && itemGroups.get(item.id)===sofa)) {
      const inside=(p: THREE.Vector3)=>Math.abs(p.x)<1.22 && Math.abs(p.z)<1.74
      const clear=(a: THREE.Vector3,b: THREE.Vector3)=>{
        const start=sofa.worldToLocal(a.clone()),end=sofa.worldToLocal(b.clone())
        if(Math.abs(start.x)<.91 && Math.abs(start.z)<1.43)return true // 펫 위에 가구를 놓았으면 밖으로 나올 수 있게 한다.
        const closeToEdge=inside(start)||inside(end)
        let enter=0,leave=1
        for(const [axis,half] of [['x',closeToEdge ? .91 : 1.22],['z',closeToEdge ? 1.43 : 1.74]] as const) {
          const delta=end[axis]-start[axis]
          if(Math.abs(delta)<.00001) {if(Math.abs(start[axis])>=half)return true;continue}
          const a=(-half-start[axis])/delta,b=(half-start[axis])/delta
          enter=Math.max(enter,Math.min(a,b));leave=Math.min(leave,Math.max(a,b))
          if(enter>leave)return true
        }
        return leave<=.001 || enter>=.999
      }
      const corners=[[-1.4,-1.95],[-1.4,1.95],[1.4,-1.95],[1.4,1.95]].map(([x,z])=>floorPoint(sofa.localToWorld(new THREE.Vector3(x,0,z))))
        .filter(point=>!inside(sofa.worldToLocal(point.clone())))
      const points=[from,to,...corners],distances=points.map(()=>Infinity),previous=points.map(()=>-1),visited=new Set<number>()
      distances[0]=0
      for(let step=0;step<points.length;step++) {
        let nearest=-1
        for(let i=0;i<points.length;i++)if(!visited.has(i) && (nearest<0 || distances[i]<distances[nearest]))nearest=i
        if(nearest<0 || !Number.isFinite(distances[nearest]) || nearest===1)break
        visited.add(nearest)
        for(let i=0;i<points.length;i++)if(i!==nearest && !visited.has(i) && clear(points[nearest],points[i])) {
          const distance=distances[nearest]+points[nearest].distanceTo(points[i])
          if(distance<distances[i]) {distances[i]=distance;previous[i]=nearest}
        }
      }
      if(Number.isFinite(distances[1])) {
        const route: THREE.Vector3[]=[]
        for(let i=1;i>0;i=previous[i])route.unshift(points[i])
        return route
      }
      return [to]
    }
    const localFrom=sofa.worldToLocal(from.clone()),localTo=sofa.worldToLocal(to.clone())
    if(localFrom.z<.95 && localTo.z>.95 && Math.abs(localFrom.x)<1.25) {
      const candidates=[-1.35,1.35].map(x=>[
        floorPoint(sofa.localToWorld(new THREE.Vector3(x,0,localFrom.z))),
        floorPoint(sofa.localToWorld(new THREE.Vector3(x,0,1.2))),to,
      ])
      candidates.sort((a,b)=>{
        const length=(points:THREE.Vector3[])=>points.reduce((sum,p,i)=>sum+p.distanceTo(i ? points[i-1] : from),0)
        return length(a)-length(b)
      })
      return candidates[0]
    }
    // 돌아올 때는 같은 경로를 역으로 따라간다.
    if(localTo.z<.95 && localFrom.z>.95 && Math.abs(localTo.x)<1.25)return floorRoute(to,from,sofa).slice(0,-1).reverse().concat(to)
    return [to]
  }
  function toggleActivity(mode: 'rest' | 'read' | 'sleep'): boolean {
    if(editingId)return false
    const furniture=currentItems.find(item=>item.slot===(mode==='rest' ? 'sofa' : mode==='sleep' ? 'bed' : 'desk'))
    if(!furniture || !room)return false
    const object=itemGroups.get(furniture.id)
    if(!object)return false
    object.scale.setScalar(1);scene.updateMatrixWorld(true)
    const active=seatId ? 'rest' : deskId ? 'read' : bedId ? 'sleep' : null
    const going=active!==mode,approach=mode==='rest' ? sofaApproach(object) : mode==='sleep' ? bedApproach(object) : deskApproach(object)
    const previousSeat=seatId ? itemGroups.get(seatId) : bedId ? itemGroups.get(bedId) : null
    const wasSleeping=Boolean(bedId)
    let from=pet.position.clone(),heading=pet.rotation.y,blend=restingBlend,lie=lyingBlend
    restRoute=[]
    function leg(to: THREE.Vector3,kind: 'walk' | 'climb',toBlend: number,toFacing?: number,toLie=0) {
      const distance=from.distanceTo(to)
      const targetHeading=toFacing ?? Math.atan2(to.x-from.x,to.z-from.z)
      if(distance<.005 && Math.abs(directionDelta(heading,targetHeading))<.01)return
      restRoute.push({from:from.clone(),to:to.clone(),kind,duration:kind==='walk' ? Math.max(.28,distance/1.35) : .55,
        fromFacing:heading,toFacing:targetHeading,fromBlend:blend,toBlend,fromLie:lie,toLie})
      from=to.clone();heading=targetHeading;blend=toBlend;lie=toLie
    }
    // 다른 활동으로 바꿀 때도 먼저 소파에서 내려온다.
    if(from.y>.12 && previousSeat)leg(wasSleeping ? bedApproach(previousSeat) : sofaApproach(previousSeat),'climb',0,previousSeat.rotation.y)
    if(going) {
      for(const point of floorRoute(floorPoint(from),approach,previousSeat ?? object))leg(point,'walk',0)
      if(mode==='rest')leg(object.localToWorld(new THREE.Vector3(0,.49,.18)),'climb',1,object.rotation.y)
      else if(mode==='sleep')leg(bedPose(object),'climb',0,object.rotation.y,1)
      else leg(approach,'climb',0,deskFacing(object,approach))
    } else {
      for(const point of floorRoute(floorPoint(from),standingPosition,object))leg(point,'walk',0)
      // 도착한 뒤 평소 바라보던 방향으로 돌아선다.
      restRoute.push({from:standingPosition.clone(),to:standingPosition.clone(),duration:.2,kind:'climb',fromFacing:heading,toFacing:facing,fromBlend:0,toBlend:0,fromLie:0,toLie:0})
    }
    seatId=going && mode==='rest' ? furniture.id : null
    deskId=going && mode==='read' ? furniture.id : null
    bedId=going && mode==='sleep' ? furniture.id : null
    restAt=performance.now()/1000;reactionAt=-10
    return going
  }
  function interact(clientX: number,clientY: number): 'rest' | 'read' | 'sleep' | 'wake' | null {
    if(!room || editingId)return null
    const rect=host.getBoundingClientRect()
    if(!rect.width || !rect.height)return null
    scene.updateMatrixWorld(true)
    raycaster.setFromCamera(new THREE.Vector2((clientX-rect.left)/rect.width*2-1,-(clientY-rect.top)/rect.height*2+1),camera)
    const hit=raycaster.intersectObjects([pet,...itemGroups.values()],true)[0]
    if(!hit)return null
    let object: THREE.Object3D | null=hit.object
    while(object) {
      if(object===pet)return seatId || deskId || bedId ? (toggleActivity(seatId ? 'rest' : deskId ? 'read' : 'sleep'),'wake') : null
      const furniture=currentItems.find(item=>['sofa','desk','bed'].includes(item.slot) && itemGroups.get(item.id)===object)
      if(furniture) {
        const mode=furniture.slot==='desk' ? 'read' : furniture.slot==='bed' ? 'sleep' : 'rest'
        if(mode==='sleep' && bedId) {toggleActivity('sleep');return 'wake'}
        if(mode==='read' ? deskId : mode==='sleep' ? bedId : seatId)return mode
        toggleActivity(mode);return mode
      }
      object=object.parent
    }
    return null
  }
  function pick(clientX: number, clientY: number, item: SceneItem): RoomPlacement | null {
    const rect = host.getBoundingClientRect()
    if (!rect.width || !rect.height) return null
    camera.updateMatrixWorld()
    raycaster.setFromCamera(new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -(clientY - rect.top) / rect.height * 2 + 1), camera)
    const old = resolvePlacement(item)
    if (!wallItem(item)) {
      const p = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      if (!p || Math.abs(p.x) > 3.05 || p.z < -2.55 || p.z > 2.6) return null
      return clampPlacement(item, { ...old, x: p.x, z: p.z })
    }
    const hits: { surface: 'left' | 'back'; point: THREE.Vector3 }[] = []
    const left = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(1, 0, 0), 2.935), new THREE.Vector3())
    const back = raycaster.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 0, 1), 2.5), new THREE.Vector3())
    if (left && left.y >= .15 && left.y <= 2.95 && left.z >= -2.5 && left.z <= 2.55) hits.push({ surface: 'left', point: left })
    if (back && back.y >= .15 && back.y <= 2.95 && back.x >= -3 && back.x <= 3) hits.push({ surface: 'back', point: back })
    hits.sort((a, b) => a.point.distanceTo(camera.position) - b.point.distanceTo(camera.position))
    const hit = hits[0]
    if (!hit) return null
    return clampPlacement(item, { ...old, surface: hit.surface, x: hit.point.x, z: hit.point.z,
      y: hit.point.y - (item.slot === 'window' ? 1.9 : 0) })
  }
  setPlacements(options.items)

  let reactionAt = -10, reactionKind = 0, selected: string | null = null, disposed = false
  let inView = true, lastFrame = -1, startedAt = performance.now() / 1000
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
  function render(milliseconds: number) {
    if (disposed || milliseconds - lastFrame < 1000 / 30) return
    lastFrame = milliseconds
    const t = milliseconds / 1000, elapsed = t - reactionAt, reacting = elapsed >= 0 && elapsed < 1.55
    const p = Math.min(1, Math.max(0, elapsed / 1.55))
    const idle = motion.matches ? 0 : Math.sin((t - startedAt) * 2.1)
    const seat=seatId ? itemGroups.get(seatId) : null
    const desk=deskId ? itemGroups.get(deskId) : null
    const bed=bedId ? itemGroups.get(bedId) : null
    let routeTime=motion.matches ? Infinity : Math.max(0,t-restAt)
    let leg: RestLeg | undefined
    for(const candidate of restRoute) {
      if(routeTime<candidate.duration) {leg=candidate;break}
      routeTime-=candidate.duration
    }
    const walking=leg?.kind==='walk'
    let stride=0,walkStrength=0,climbStrength=0,climbProgress=0
    if(leg) {
      const progress=Math.min(1,routeTime/leg.duration)
      const ease=progress*progress*(3-2*progress)
      pet.position.copy(leg.from).lerp(leg.to,walking ? progress : ease)
      pet.rotation.y=leg.fromFacing+directionDelta(leg.fromFacing,leg.toFacing)*Math.min(1,progress*4)
      restingBlend=THREE.MathUtils.lerp(leg.fromBlend,leg.toBlend,ease)
      lyingBlend=THREE.MathUtils.lerp(leg.fromLie,leg.toLie,ease)
      if(!walking && Math.abs(leg.to.y-leg.from.y)>.1) {
        climbProgress=progress;climbStrength=Math.sin(progress*Math.PI)
      }
      if(walking) {
        pet.position.y=0
        stride=Math.sin((t-restAt)*Math.PI*5)
        walkStrength=Math.min(1,progress*8,(1-progress)*8)
      }
    } else {
      pet.position.copy(seat ? seat.localToWorld(new THREE.Vector3(0,.49,.18)) : desk ? deskApproach(desk) : bed ? bedPose(bed) : standingPosition)
      pet.rotation.y=seat ? seat.rotation.y : desk ? deskFacing(desk,pet.position) : bed ? bed.rotation.y : facing
      restingBlend=seat ? 1 : 0
      lyingBlend=bed ? 1 : 0
    }
    pet.position.y += walking ? 0 : idle*(seat || bed ? .008 : .018)
    pet.rotation.x=-lyingBlend*Math.PI/2
    pet.rotation.z = stride*walkStrength*.025
    pet.scale.setScalar(1-lyingBlend*.32)
    const reading=Boolean(desk && !leg)
    const readNod=reading ? .075+(motion.matches ? 0 : Math.sin(t*.9)*.02) : 0
    body.rotation.x=-restingBlend*.1+walkStrength*.035+climbStrength*.1+readNod
    body.scale.set(growth * (1 - idle * .007 + restingBlend*.025), growth * (1 + idle * .012 - restingBlend*.08), growth)
    eyes.forEach(eye=>{eye.scale.y=reading ? .8 : 1-Math.max(restingBlend,lyingBlend)*.87})
    sprout.rotation.z = motion.matches ? 0 : Math.sin(t * 2) * .035
    leftArm.rotation.z = -.45+restingBlend*.35; rightArm.rotation.z = .45-restingBlend*.35
    leftArm.rotation.x=-stride*walkStrength*.45-climbStrength*.3;rightArm.rotation.x=stride*walkStrength*.45-climbStrength*.3
    leftArm.position.z=.015-lyingBlend*.28;rightArm.position.z=.015-lyingBlend*.28
    if(reading) {
      leftArm.rotation.x=-.7;rightArm.rotation.x=-.8
      leftArm.rotation.z=.4;rightArm.rotation.z=-.4
    }
    readingBook.visible=reading
    deskBooks.forEach((book,id)=>{book.visible=!(reading && id===deskId)})
    if(reading && desk) {
      readingBook.position.copy(desk.localToWorld(new THREE.Vector3(.12,.94,0)))
      readingBook.rotation.y=desk.rotation.y
      const flip=motion.matches ? 0 : Math.max(0,(t%5-4)/1)
      turningPage.rotation.z=flip*Math.PI
    }
    feet.forEach((foot,i)=>{
      const step=stride*(i ? -1 : 1)*walkStrength
      const climbStep=climbStrength*Math.max(0,Math.sin(climbProgress*Math.PI*2+(i ? Math.PI : 0)))
      foot.position.y=Math.max(0,step)*.09+climbStep*.13
      foot.position.z=step*.13+climbStep*.1-lyingBlend*.4
      foot.rotation.x=-Math.max(0,step)*.2
    })
    if (reacting && !seat && !desk && !bed && restingBlend===0 && lyingBlend===0) {
      if (motion.matches) pet.scale.setScalar(1.015)
      else if (reactionKind === 0) {
        pet.position.y += Math.sin(p * Math.PI) * .48
        pet.rotation.z = Math.sin(p * Math.PI * 4) * .08
      } else if (reactionKind === 1) {
        const ease = p * p * (3 - 2 * p)
        pet.rotation.y = facing + ease * Math.PI * 2
        pet.position.y += Math.sin(p * Math.PI) * .12
      } else {
        rightArm.rotation.z = 2.2 + Math.sin(p * Math.PI * 8) * .35
        pet.rotation.z = Math.sin(p * Math.PI * 2) * .08
      }
    }
    sparkles.visible = reacting && !seat && !desk && !bed && !motion.matches
    sparkles.children.forEach((sparkle, i) => {
      sparkle.position.set((i - 1) * .65, 1.65 + p * .65 + (i % 2) * .22, room ? .8 : .2)
      sparkle.scale.setScalar(Math.sin(p * Math.PI) * (.5 + i * .1))
      sparkle.rotation.y = facing
    })
    itemGroups.forEach((object, id) => {
      object.scale.setScalar(id === selected && id!==seatId && id!==deskId && id!==bedId ? 1.13 + (motion.matches ? 0 : Math.sin(t * 3) * .015) : 1)
    })
    renderer.render(scene, camera)
  }
  function updateLoop() {
    renderer.setAnimationLoop(!document.hidden && inView && !disposed ? render : null)
  }
  function resize() {
    const width = host.clientWidth, height = host.clientHeight
    if (!width || !height) return
    const aspect = width / height, heightOfView = room ? Math.max(7.9, 8.7 / aspect) : 3.5
    camera.left = -heightOfView * aspect / 2; camera.right = -camera.left
    camera.top = heightOfView / 2; camera.bottom = -camera.top
    camera.updateProjectionMatrix()
    renderer.setSize(width, height, false)
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(host)
  const intersection = new IntersectionObserver(entries => { inView = entries[0]?.isIntersecting ?? true; updateLoop() })
  intersection.observe(host)
  document.addEventListener('visibilitychange', updateLoop)
  renderer.domElement.addEventListener('webglcontextlost', options.onContextLost)
  resize(); updateLoop()
  return {
    react(kind) { reactionKind = kind % 3; reactionAt = performance.now() / 1000 },
      interact,
      rest: ()=>toggleActivity('rest'),
      read: ()=>toggleActivity('read'),
      sleep: ()=>toggleActivity('sleep'),
    select(id) { selected = id },
    setPlacements,
    pick,
      editing(id) {
        editingId = id
        if(id) {seatId=null;deskId=null;bedId=null;restRoute=[];restingBlend=0;lyingBlend=0;restAt=-10}
        updateMarker()
      },
    dispose() {
      disposed = true; renderer.setAnimationLoop(null)
      resizeObserver.disconnect(); intersection.disconnect()
      document.removeEventListener('visibilitychange', updateLoop)
      renderer.domElement.removeEventListener('webglcontextlost', options.onContextLost)
      geometry.forEach(value => value.dispose()); materials.forEach(value => value.dispose())
      renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove()
    },
  }
}
