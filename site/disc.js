const TURN = Math.PI * 2
const MOST_CELLS = 2900
const HUB = 0.3
const REEF = ["#e9c877", "#86b98a", "#f3e2b3", "#b99a5f", "#a9d3a0", "#d9a95c", "#5f9f80"]
const KINDS = {
  reserved: "#ffffff", fat1: "#ffffff", fat2: "#d5e9ee", root: "#a9cbd6", dir: "#a9cbd6",
  free: "#154f73", tail: "#154f73", bad: "#04182a", lost: "#d58ad0"
}
const WATER = "#0b3a5b"
const CORAL = "#ff6a4d"
const still = matchMedia("(prefers-reduced-motion: reduce)")

export const colorOf = entry => entry.kind === "dir" ? KINDS.dir : REEF[entry.first % REEF.length]

function pitchFor(count) {
  const both = 1 + HUB
  return (Math.sqrt(both * both + 4 * count * (1 - HUB * HUB) / Math.PI) - both) * Math.PI / (2 * count)
}

export class Disc extends EventTarget {
  constructor(canvas) {
    super()
    this.canvas = canvas
    this.pen = canvas.getContext("2d")
    this.base = document.createElement("canvas")
    this.selected = null
    this.cursor = null
    this.shown = 1
    new ResizeObserver(() => this.resize()).observe(canvas)
    canvas.addEventListener("pointermove", event => event.pointerType !== "touch" && this.point(this.cellAt(event)))
    canvas.addEventListener("pointerleave", () => this.point(null))
    canvas.addEventListener("click", event => {
      const cell = this.cellAt(event)
      this.point(cell)
      this.pick(cell)
    })
    canvas.addEventListener("keydown", event => this.key(event))
    canvas.addEventListener("blur", () => this.point(null))
  }

  show(volume) {
    const { spans, sectors, sectorsPerCluster, dataStart, clusters, entries } = volume
    this.volume = volume
    this.runs = new Map()
    for (const span of spans) {
      if (!span.owner) continue
      if (!this.runs.has(span.owner)) this.runs.set(span.owner, [])
      this.runs.get(span.owner).push(span)
    }
    for (const list of this.runs.values()) list.sort((a, b) => a.logical - b.logical)
    this.perCell = Math.max(1, Math.ceil(clusters / MOST_CELLS))
    const step = this.step = this.perCell * sectorsPerCluster
    this.front = Math.ceil(dataStart / step)
    this.count = this.front + Math.ceil(clusters / this.perCell)
    this.owners = new Uint32Array(this.count)
    this.kinds = new Array(this.count).fill("free")
    const covered = new Uint32Array(this.count)
    for (const span of spans) {
      if (span.kind === "free" || span.kind === "tail") continue
      const end = Math.min(span.start + span.count, dataStart + clusters * sectorsPerCluster)
      for (let at = span.start; at < end;) {
        const cell = this.cellOf(at)
        const next = Math.min(end, cell < this.front ? Math.min(dataStart, (cell + 1) * step) : dataStart + (cell - this.front + 1) * step)
        if (next - at > covered[cell]) {
          covered[cell] = next - at
          this.kinds[cell] = span.kind
          this.owners[cell] = span.owner
        }
        at = next
      }
    }
    this.entries = new Map(entries.map(entry => [entry.id, entry]))
    this.canvas.setAttribute("aria-valuemax", this.count - 1)
    this.cursor = null
    this.selected = null
    this.path = []
    this.resize()
  }

  cellOf(sector) {
    const { dataStart } = this.volume
    return sector < dataStart ? Math.floor(sector / this.step) : this.front + Math.floor((sector - dataStart) / this.step)
  }

  select(id) {
    this.selected = id
    const runs = this.runs.get(id) ?? []
    this.path = runs.map(run => [this.cellOf(run.start), this.cellOf(run.start + run.count - 1)])
    const token = this.token = {}
    if (still.matches || !this.path.length) {
      this.shown = 1
      return this.draw()
    }
    const cells = this.path.reduce((sum, [from, to]) => sum + to - from + 1, 0)
    const length = Math.min(900, 220 + cells * 3)
    const begin = performance.now()
    const frame = now => {
      if (this.token !== token) return
      this.shown = Math.min(1, Math.max(0, now - begin) / length)
      this.draw()
      if (this.shown < 1) requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
  }

  resize() {
    const size = this.canvas.clientWidth
    if (!size || !this.volume) return
    const ratio = Math.min(3, devicePixelRatio || 1)
    for (const canvas of [this.canvas, this.base]) canvas.width = canvas.height = Math.round(size * ratio)
    this.ratio = ratio
    this.middle = size / 2
    this.outer = size / 2 - 3
    this.pitch = Math.min(this.outer / 8, this.outer * pitchFor(this.count))
    this.start = this.outer - this.pitch / 2
    this.drawBase()
    this.draw()
  }

  angleOf(length) {
    const { start, pitch } = this
    return (start - Math.sqrt(Math.max(0, start * start - pitch * length / Math.PI))) * TURN / pitch
  }

  lengthOf(angle) {
    return this.start * angle - this.pitch * angle * angle / (2 * TURN)
  }

  place(cell) {
    const angle = this.angleOf((cell + 0.5) * this.pitch)
    return { angle, radius: this.start - this.pitch * angle / TURN }
  }

  spot(cell, pull = 1) {
    const { angle, radius } = this.place(cell)
    return [this.middle + Math.sin(angle) * radius * pull, this.middle - Math.cos(angle) * radius * pull]
  }

  tile(pen, cell, gap) {
    const { angle, radius } = this.place(cell)
    const half = (this.pitch - gap) / 2
    const turn = angle - Math.PI / 2
    pen.beginPath()
    pen.arc(this.middle, this.middle, radius + half, turn - half / radius, turn + half / radius)
    pen.arc(this.middle, this.middle, radius - half, turn + half / radius, turn - half / radius, true)
    pen.closePath()
  }

  drawBase() {
    const pen = this.base.getContext("2d")
    const gap = Math.max(0.6, this.pitch * 0.14)
    pen.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    pen.clearRect(0, 0, this.middle * 2, this.middle * 2)
    pen.fillStyle = WATER
    pen.beginPath()
    pen.arc(this.middle, this.middle, this.outer + 3, 0, TURN)
    pen.fill()
    for (let cell = 0; cell < this.count; cell++) {
      const kind = this.kinds[cell]
      pen.fillStyle = kind === "file" ? colorOf(this.entries.get(this.owners[cell])) : KINDS[kind]
      this.tile(pen, cell, gap)
      pen.fill()
    }
  }

  draw() {
    const { pen } = this
    if (!this.volume || !this.middle) return
    pen.setTransform(1, 0, 0, 1, 0, 0)
    pen.clearRect(0, 0, this.canvas.width, this.canvas.height)
    pen.drawImage(this.base, 0, 0)
    pen.setTransform(this.ratio, 0, 0, this.ratio, 0, 0)
    this.drawPath()
    if (this.cursor !== null) {
      this.tile(pen, this.cursor, -2)
      pen.lineWidth = 2
      pen.strokeStyle = "#ffffff"
      pen.stroke()
    }
  }

  drawPath() {
    const { pen, path } = this
    const cells = path.reduce((sum, [from, to]) => sum + to - from + 1, 0)
    let left = Math.ceil(cells * this.shown)
    const reached = []
    for (const [from, to] of path) {
      if (left <= 0) break
      reached.push(from)
      for (let cell = from; cell <= to && left > 0; cell++, left--) {
        pen.fillStyle = WATER
        this.tile(pen, cell, -1.5)
        pen.fill()
        pen.fillStyle = CORAL
        this.tile(pen, cell, 0)
        pen.fill()
      }
    }
    pen.lineCap = "round"
    for (let i = 1; i < Math.min(reached.length, 300); i++) this.jump(path[i - 1][1], reached[i])
  }

  jump(from, to) {
    const { pen } = this
    const [x, y] = this.spot(from)
    const [u, v] = this.spot(to)
    const bend = this.bend(x - this.middle, y - this.middle, u - this.middle, v - this.middle).map(n => n + this.middle)
    for (const [width, color] of [[4.5, WATER], [2, CORAL]]) {
      pen.lineWidth = width
      pen.strokeStyle = color
      pen.beginPath()
      pen.moveTo(x, y)
      pen.quadraticCurveTo(...bend, u, v)
      pen.stroke()
    }
    pen.fillStyle = "#ffffff"
    pen.beginPath()
    pen.arc(u, v, Math.max(2.5, this.pitch * 0.32), 0, TURN)
    pen.fill()
  }

  bend(x, y, u, v) {
    const [mx, my] = [(x + u) / 2, (y + v) / 2]
    const span = Math.hypot(u - x, v - y) || 1
    const [nx, ny] = [(y - v) / span, (u - x) / span]
    const side = mx * nx + my * ny
    const clear = this.outer * HUB * 1.2
    const far = Math.abs(side)
    const wanted = far < clear ? clear : Math.max(clear, far * (1 - 0.45 * Math.min(1, span / this.outer)))
    const shift = 2 * ((side < 0 ? -wanted : wanted) - side)
    return [mx + nx * shift, my + ny * shift]
  }

  cellAt(event) {
    const box = this.canvas.getBoundingClientRect()
    return this.cellNear(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2)
  }

  cellNear(x, y) {
    if (!this.volume) return null
    const radius = Math.hypot(x, y)
    if (radius > this.outer + 3) return null
    const angle = (Math.atan2(x, -y) + TURN) % TURN
    const ring = Math.max(0, Math.round((this.start - radius) / this.pitch - angle / TURN))
    const cell = Math.floor(this.lengthOf(angle + TURN * ring) / this.pitch)
    return cell >= 0 && cell < this.count ? cell : null
  }

  point(cell) {
    if (this.cursor === cell) return
    this.cursor = cell
    if (cell !== null) {
      this.canvas.setAttribute("aria-valuenow", cell)
      this.canvas.setAttribute("aria-valuetext", this.describe(cell).join(", "))
    }
    this.draw()
    this.dispatchEvent(new CustomEvent("point", { detail: cell }))
  }

  pick(cell) {
    if (cell !== null && this.owners[cell]) this.dispatchEvent(new CustomEvent("pick", { detail: this.owners[cell] }))
  }

  key(event) {
    const at = this.cursor ?? this.path[0]?.[0] ?? 0
    const across = way => {
      const { angle, radius } = this.place(at)
      const next = radius + way * this.pitch
      return this.cellNear(Math.sin(angle) * next, -Math.cos(angle) * next) ?? at
    }
    const moves = {
      ArrowRight: () => at + 1, ArrowLeft: () => at - 1, ArrowUp: () => across(1), ArrowDown: () => across(-1),
      PageDown: () => at + 100, PageUp: () => at - 100, Home: () => 0, End: () => this.count - 1
    }
    if (event.key === "Enter" || event.key === " ") this.pick(at)
    else if (Object.hasOwn(moves, event.key)) this.point(Math.min(this.count - 1, Math.max(0, moves[event.key]())))
    else return
    event.preventDefault()
  }

  describe(cell) {
    const { sectorsPerCluster, dataStart, clusters } = this.volume
    const number = n => n.toLocaleString("en-US")
    const range = (from, to, one, many) => from === to ? one + " " + number(from) : many + " " + number(from) + " to " + number(to)
    const names = {
      reserved: "Boot sector", fat1: "Allocation table", fat2: "Allocation table, second copy", root: "Root folder",
      free: "Free", bad: "Marked as bad", lost: "In use, but no file owns it", tail: "Not used"
    }
    const what = this.owners[cell] ? this.entries.get(this.owners[cell]).path.split("/").at(-1) : names[this.kinds[cell]]
    if (cell < this.front) {
      return [range(cell * this.step, Math.min(dataStart, (cell + 1) * this.step) - 1, "Sector", "Sectors"), what]
    }
    const first = 2 + (cell - this.front) * this.perCell
    return [range(first, Math.min(clusters + 1, first + this.perCell - 1), "Cluster", "Clusters"), what]
  }
}
