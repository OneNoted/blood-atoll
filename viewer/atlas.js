"use strict"

const $ = id => document.getElementById(id)

function showVolume(volume, image) {
  const { entries, spans, sectors, sectorBytes, sectorsPerCluster, dataStart, clusters } = volume
  const unit = sectorBytes * sectorsPerCluster
  const files = [null, ...entries]
  const runs = files.map(() => [])
  const categories = {
    reserved: "Reserved", fat1: "FAT 1", fat2: "FAT 2", root: "Root",
    dir: "Directory", file: "File", free: "Free", bad: "Bad", lost: "Lost", tail: "Tail"
  }
  const total = sectors * sectorBytes
  const last = sectors - 1
  const maxZoom = Math.max(0, Math.ceil(Math.log2(sectors / 128)))
  const pageSize = 100
  const number = n => n.toLocaleString("en-US")
  const hex = (n, width) => n.toString(16).toUpperCase().padStart(width, "0")
  const bytes = n => number(n) + " B"
  const icon = kind => {
    const shape = document.createElementNS("http://www.w3.org/2000/svg", "svg")
    const line = document.createElementNS(shape.namespaceURI, "path")
    shape.setAttribute("viewBox", "0 0 24 24")
    shape.setAttribute("aria-hidden", "true")
    line.setAttribute("fill", "none")
    line.setAttribute("stroke", "currentColor")
    line.setAttribute("stroke-width", "1.8")
    line.setAttribute("stroke-linejoin", "round")
    line.setAttribute("d", kind === "dir"
      ? "M2 5h7l3 3h10v12H2zM2 10h20"
      : "M5 2h9l5 5v15H5zM14 2v6h5M8 13h8M8 17h6")
    shape.append(line)
    return shape
  }

  for (const span of spans) {
    if (span.owner) runs[span.owner].push(span)
  }
  for (const list of runs) list.sort((a, b) => a.logical - b.logical)

  const decode = text => Uint8Array.from(atob(text), c => c.charCodeAt(0))
  const pieces = volume.image?.map(piece => ({ start: piece.start * sectorBytes, data: decode(piece.data) }))
  const included = entries.filter(e => e.content !== undefined)
  const contents = new Map(included.map(e => [e.id, decode(e.content)]))
  const hasEverything = !!(image || pieces)

  let sector = 0
  let selected = 0
  let zoom = 0
  let page = 0
  let tab = "entry"
  let highlight = null
  let visible = []
  const tabs = Array.from(document.querySelectorAll("[data-tab]"))

  function node(tag, value = "", style = "") {
    const el = document.createElement(tag)
    el.textContent = value
    if (style) el.className = style
    return el
  }

  function action(label, fn) {
    const button = node("button", label)
    button.addEventListener("click", fn)
    return button
  }

  function describe(container, fields) {
    container.replaceChildren()
    for (const [label, value] of fields) {
      const row = node("div")
      const data = node("dd")
      data.append(value)
      row.append(node("dt", label), data)
      container.append(row)
    }
  }

  function size(n) {
    if (n < 1024) return bytes(n)
    const mib = n >= 1048576
    const amount = n / (mib ? 1048576 : 1024)
    return Number(amount.toFixed(amount < 10 ? 2 : 1)) + (mib ? " MiB" : " KiB")
  }

  function setup() {
    const id = hex(volume.serial, 8)
    const subset = included.length
    $("mode").textContent = hasEverything ? "Full image" : subset ? subset + " included" : "Metadata only"
    $("label").textContent = volume.label || "Untitled volume"
    $("identity").textContent = "FAT" + volume.bits + "  /  " + id.slice(0, 4) + "-" + id.slice(4) + "  /  " + bytes(sectorBytes) + " sectors"
    $("footnote").textContent = image ? "The image stays on this computer." : hasEverything ? "Includes free space and slack."
      : subset ? "Selected files only. Slack is excluded." : "File contents are excluded."
    describe($("metrics"), [
      ["Capacity", size(total)], ["Free", size(volume.free * unit)],
      ["Files", number(volume.files)], ["Split chains", number(volume.fragmented)]
    ])
    const geometry = [
      ["Sectors", number(sectors)], ["Clusters", number(clusters)],
      ["Allocation unit", size(unit)], ["Bad clusters", number(volume.bad)],
      ["Tables", volume.copies + " × " + number(volume.tableSectors) + " sectors"],
      ["Root sector", number(volume.rootStart)], ["First data sector", number(dataStart)]
    ]
    if (volume.fsinfo) geometry.push(["FSInfo sector", number(volume.fsinfo)])
    if (volume.backup) geometry.push(["Boot copy", "Sector " + number(volume.backup)])
    describe($("geometry"), geometry)
    $("problems").replaceChildren(...volume.problems.map(problem => node("li", problem.text, problem.harmless ? "" : "damage")))
    $("problems").hidden = !volume.problems.length
    $("legend").replaceChildren()
    const kinds = new Set(spans.map(span => span.kind))
    for (const [kind, title] of Object.entries(categories)) {
      if (!kinds.has(kind) || kind === "fat2") continue
      const legend = node("span")
      const chip = node("i")
      chip.dataset.kind = kind
      legend.append(chip, kind === "fat1" ? "FAT" : title)
      $("legend").append(legend)
    }
    $("scrub").max = last
    $("go").max = last
    $("query").oninput = filterEntries
    $("filter").onchange = filterEntries
    $("older").onclick = () => { page--; renderList() }
    $("newer").onclick = () => { page++; renderList() }
    $("browse").onclick = () => $("query").focus()
    $("go").onchange = () => {
      const n = $("go").valueAsNumber
      if (Number.isInteger(n) && n >= 0 && n < sectors) selectSector(n)
      else $("go").value = sector
    }
    $("go").onkeydown = event => {
      if (event.key === "Enter") $("go").blur()
    }
    $("scrub").oninput = () => selectSector(Number($("scrub").value))
    $("back").onclick = () => selectSector(sector - 128 * 2 ** zoom)
    $("forward").onclick = () => selectSector(sector + 128 * 2 ** zoom)
    $("in").onclick = () => setZoom(zoom - 1)
    $("out").onclick = () => setZoom(zoom + 1)
    $("fit").onclick = () => setZoom(maxZoom)
    $("grid").onkeydown = mapKeys
    for (const button of tabs) button.onclick = () => {
      tab = button.dataset.tab
      renderPanel()
    }
    filterEntries()
    const initial = included[0] ||
      entries.find(e => e.kind === "file" && e.size > 0) || entries[0]
    if (initial) selectEntry(initial)
    else selectSector(0)
  }

  function matches(item) {
    switch ($("filter").value) {
      case "included": return item.kind === "file" && (hasEverything || contents.has(item.id))
      case "split": return item.runs > 1
      case "hidden": return item.flags.includes("H")
      case "readonly": return item.flags.includes("R")
      case "empty": return item.kind === "file" && !item.size
      default: return true
    }
  }

  function filterEntries() {
    const query = $("query").value.trim().toUpperCase()
    visible = entries.filter(e => matches(e) &&
      (e.path.toUpperCase().includes(query) || e.alias.toUpperCase().includes(query)))
    if (!query && $("filter").value === "all") {
      const children = files.map(() => [])
      for (const e of entries) children[e.parent].push(e)
      visible = []
      function visit(id) {
        for (const e of children[id]) {
          visible.push(e)
          if (e.kind === "dir") visit(e.id)
        }
      }
      visit(0)
    }
    page = 0
    renderList()
  }

  function renderList() {
    const list = $("entries")
    list.replaceChildren()
    const searching = $("query").value.trim() || $("filter").value !== "all"
    const first = page * pageSize
    for (const e of visible.slice(first, first + pageSize)) {
      const path = e.path.split("/")
      const row = action("", () => {
        selectEntry(e)
        if (matchMedia("(max-width: 730px)").matches) {
          $("grid").focus({ preventScroll: true })
          document.querySelector(".chart").scrollIntoView()
        }
      })
      row.className = "node"
      row.dataset.id = e.id
      row.title = e.path + "  ·  " + e.alias
      row.setAttribute("aria-label", e.path)
      if (!searching) row.style.paddingLeft = (9 + Math.min(5, path.length - 2) * 13) + "px"
      row.append(icon(e.kind), node("span", searching ? e.path : path.at(-1), "title"))
      if (contents.has(e.id)) row.append(node("span", "incl.", "tag"))
      if (e.runs > 1) row.append(node("span", e.runs + " runs", "split"))
      if (e.kind === "file") row.append(node("span", size(e.size), "amount"))
      list.append(row)
    }
    if (!visible.length) list.append(node("p", entries.length ? "No matching entries" : "This volume is empty", "note"))
    $("count").textContent = number(visible.length)
    $("pages").hidden = visible.length <= pageSize
    $("older").disabled = page === 0
    $("newer").disabled = first + pageSize >= visible.length
    $("results").textContent = (first + 1) + " – " + Math.min(first + pageSize, visible.length)
    list.scrollTop = 0
    markSelection()
  }

  function markSelection() {
    for (const row of $("entries").querySelectorAll(".node")) {
      row.setAttribute("aria-current", Number(row.dataset.id) === selected ? "true" : "false")
    }
  }

  function spanAt(n) {
    let lo = 0
    let hi = spans.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      const current = spans[mid]
      if (n < current.start) hi = mid
      else if (n >= current.start + current.count) lo = mid + 1
      else return current
    }
    throw new Error("Sector outside index")
  }

  function selectEntry(item) {
    selected = item.id
    sector = runs[item.id][0]?.start ?? Math.floor(item.record / sectorBytes)
    tab = "entry"
    highlight = null
    zoom = 0
    render()
  }

  function selectSector(n) {
    sector = Math.min(last, Math.max(0, n))
    selected = spanAt(sector).owner
    highlight = null
    render()
  }

  function inspectBytes(address, count) {
    sector = Math.floor(address / sectorBytes)
    highlight = { start: address % sectorBytes, count }
    tab = "hex"
    zoom = 0
    render()
  }

  function setZoom(next) {
    zoom = Math.min(maxZoom, Math.max(0, next))
    renderMap()
  }

  function mapKeys(event) {
    const step = 2 ** zoom
    const move = {
      ArrowLeft: -step, ArrowRight: step, ArrowUp: -16 * step, ArrowDown: 16 * step,
      PageUp: -128 * step, PageDown: 128 * step, Home: -sector, End: last - sector
    }
    if (Object.hasOwn(move, event.key)) selectSector(sector + move[event.key])
    else if (event.key === "+" || event.key === "=") setZoom(zoom - 1)
    else if (event.key === "-") setZoom(zoom + 1)
    else return
    event.preventDefault()
  }

  function renderMap() {
    const step = 2 ** zoom
    const width = 128 * step
    const start = Math.floor(sector / width) * width
    const end = Math.min(sectors, start + width)
    const grid = $("grid")
    grid.replaceChildren()
    $("go").value = sector
    $("scrub").value = sector
    $("in").disabled = zoom === 0
    $("out").disabled = zoom === maxZoom
    $("back").disabled = start === 0
    $("forward").disabled = end === sectors
    $("range").textContent = "Sectors " + number(start) + " – " + number(end - 1)
    $("resolution").textContent = step === 1 ? "1 sector / cell" : number(step) + " sectors / cell"
    for (let i = 0; i < 128; i++) {
      const at = start + i * step
      if (i % 16 === 0) grid.append(node("span", at >= sectors ? "" : at, "axis"))
      if (at >= sectors) {
        grid.append(node("span"))
        continue
      }
      const span = spanAt(at)
      const stop = Math.min(sectors, at + step)
      const here = at <= sector && sector < stop
      const mixed = stop > span.start + span.count
      const focus = mixed && span.kind === "free" ? span.start + span.count : at
      const representative = here ? spanAt(sector) : spanAt(focus)
      const cell = node("span", "", "cell")
      cell.dataset.kind = representative.kind
      cell.dataset.sector = at
      cell.classList.toggle("mixed", mixed)
      cell.classList.toggle("active", here)
      cell.classList.toggle("belongs", !!selected && representative.owner === selected)
      const title = representative.owner ? files[representative.owner].path : categories[representative.kind]
      cell.title = step === 1 ? at + " · " + title : at + "–" + (stop - 1) + " · " + (mixed ? "Mixed" : title)
      cell.onclick = () => {
        if (step > 1) zoom--
        selectSector(here ? sector : focus)
        grid.focus({ preventScroll: true })
      }
      grid.append(cell)
    }
    const span = spanAt(sector)
    const offset = (sector - span.start) * sectorBytes + span.logical
    const owner = files[span.owner]
    const where = owner ? owner.path + (span.kind === "file" && offset >= owner.size ? " · slack" : " · +" + number(offset) + " B") : categories[span.kind]
    $("cursor").textContent = "Sector " + number(sector) + "   /   " + where
  }

  function render() {
    markSelection()
    renderMap()
    renderPanel()
  }

  function addHeading(text) {
    $("panel").append(node("h2", text))
  }

  function addNote(text) {
    $("panel").append(node("p", text, "note"))
  }

  function byteLocator(item) {
    const box = node("div", "", "locate")
    const label = node("label", "File byte")
    const field = node("input")
    label.htmlFor = field.id = "fileByte"
    field.type = "number"
    field.min = 0
    field.max = item.size - 1
    field.value = 0
    field.required = true
    const locate = () => {
      if (!field.reportValidity()) return
      const n = field.valueAsNumber
      const run = runs[item.id].find(r => n >= r.logical && n < r.logical + r.bytes)
      const address = run.start * sectorBytes + n - run.logical
      inspectBytes(address, 1)
    }
    field.onkeydown = event => {
      if (event.key === "Enter") locate()
    }
    box.append(label, field, action("Locate", locate))
    $("panel").append(box)
  }

  function entryPanel(item) {
    const details = node("dl")
    if (item) {
      addHeading(item.path)
      const allocated = item.clusters * unit
      const fields = [
        ["Alias", item.alias], ["Attributes", item.flags],
        ["Start cluster", item.first || "None"], ["Extents", number(item.runs)],
        ["Allocated", bytes(allocated)]
      ]
      if (item.kind === "file") fields.push(["File length", bytes(item.size)], ["Slack", bytes(allocated - item.size)])
      fields.push(["Created", item.created], ["Modified", item.modified], ["Accessed", item.accessed],
        ["Directory record", action("Byte " + number(item.record), () => inspectBytes(item.record, 32))],
        ["Long name slots", item.longSlots])
      describe(details, fields)
    } else {
      const span = spanAt(sector)
      addHeading(categories[span.kind])
      const fields = [
        ["Sector", number(sector)], ["Byte address", number(sector * sectorBytes)],
        ["First sector", number(span.start)], ["Last sector", number(span.start + span.count - 1)],
        ["Region", bytes(span.count * sectorBytes)]
      ]
      if (sector >= dataStart && sector < dataStart + clusters * sectorsPerCluster) {
        fields.push(["Cluster", number(2 + Math.floor((sector - dataStart) / sectorsPerCluster))])
      }
      if (span.kind.startsWith("fat")) {
        const first = Math.floor((sector - span.start) * sectorBytes * 8 / volume.bits)
        const stop = Math.min(clusters + 2, Math.ceil((sector + 1 - span.start) * sectorBytes * 8 / volume.bits))
        fields.push(["Table entries", first < stop ? first + " – " + (stop - 1) : "Padding"])
      }
      describe(details, fields)
    }
    $("panel").append(details)
    if (item?.kind === "file" && item.size) byteLocator(item)
  }

  function runPanel(item, showFrom) {
    const current = spanAt(sector)
    const list = item ? runs[item.id] : spans.filter(s => s.kind === current.kind)
    addHeading(item?.path ?? categories[current.kind])
    if (!list.length) {
      addNote("No allocated sectors.")
      return
    }
    const scroll = node("div", "", "scroll")
    const table = node("table")
    const labels = node("tr")
    for (const label of ["Start sector", "Sectors", "Image byte", "Logical byte", "Used bytes"]) labels.append(node("th", label))
    table.append(labels)
    const currentIndex = list.indexOf(current)
    const first = showFrom ?? Math.floor(Math.max(currentIndex, 0) / 256) * 256
    const shown = list.slice(first, first + 256)
    for (const run of shown) {
      const row = node("tr")
      if (run === current) row.className = "active"
      const cell = node("td")
      cell.append(action(number(run.start), () => selectSector(run.start)))
      row.append(cell)
      for (const n of [run.count, run.start * sectorBytes, run.logical, run.bytes]) row.append(node("td", number(n)))
      table.append(row)
    }
    scroll.append(table)
    $("panel").append(scroll)
    if (list.length > shown.length) {
      const navigate = index => {
        $("panel").replaceChildren()
        runPanel(item, index)
      }
      const previous = action("Previous", () => navigate(first - 256))
      const next = action("Next", () => navigate(first + 256))
      previous.disabled = first === 0
      next.disabled = first + 256 >= list.length
      const pagination = node("div", "", "row note")
      pagination.append(previous, (first + 1) + " – " + (first + shown.length) + " of " + list.length, next)
      $("panel").append(pagination)
    }
    const active = table.querySelector(".active")
    if (active) scroll.scrollTop = active.offsetTop - table.offsetTop - 48
  }

  function sectorBytesAt(span) {
    const start = sector * sectorBytes
    if (image) return image.subarray(start, start + sectorBytes)
    if (pieces) {
      const piece = pieces.find(p => start >= p.start && start < p.start + p.data.length)
      return piece ? piece.data.subarray(start - piece.start, start - piece.start + sectorBytes) : new Uint8Array(sectorBytes)
    }
    const logical = span.logical + (sector - span.start) * sectorBytes
    const content = contents.get(span.owner)
    return content && logical < content.length ? content.subarray(logical, logical + sectorBytes) : null
  }

  function hexPanel() {
    const address = sector * sectorBytes
    addHeading("Sector " + number(sector))
    if (highlight) addNote("Image byte " + number(address + highlight.start) + " · sector offset " + highlight.start)
    const span = spanAt(sector)
    const data = sectorBytesAt(span)
    if (!data) {
      addNote(contents.size ? "These bytes are outside the selected file contents." :
        "This report contains metadata only. Use --include /PATH for selected files or --all for the entire image.")
      return
    }
    const block = node("div", "", "scroll hex")
    for (let start = 0; start < sectorBytes; start += 16) {
      const row = node("div")
      row.append(node("b", hex(address + start, 8) + "   "))
      let ascii = ""
      for (let i = start; i < start + 16; i++) {
        const c = data[i]
        const pair = c === undefined ? "··" : hex(c, 2)
        const active = highlight && i >= highlight.start && i < highlight.start + highlight.count
        row.append(active ? node("mark", pair) : pair, i % 16 === 7 ? "  " : " ")
        ascii += c === undefined ? " " : c >= 32 && c <= 126 ? String.fromCharCode(c) : "."
      }
      row.append(node("b", "  " + ascii))
      block.append(row)
    }
    $("panel").append(block)
    if (highlight) block.scrollTop = Math.max(0, Math.floor(highlight.start / 16) - 2) * block.firstElementChild.offsetHeight
    addNote(hasEverything ? "Absolute image byte addresses in hexadecimal · ASCII preview" :
      "Dots indicate omitted bytes. File slack is excluded.")
  }

  function renderPanel() {
    const item = files[selected]
    $("marker").textContent = "0x" + hex(sector * sectorBytes, 8)
    for (const button of tabs) button.setAttribute("aria-pressed", String(button.dataset.tab === tab))
    $("panel").replaceChildren()
    if (tab === "entry") entryPanel(item)
    else if (tab === "runs") runPanel(item)
    else hexPanel()
  }

  setup()
}

const embedded = JSON.parse($("volume").textContent)
if (embedded) showVolume(embedded)
