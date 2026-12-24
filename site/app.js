import { anyPartition, loadAtoll } from "./atoll.js"
import { Disc } from "./disc.js"
import { previewOf } from "./preview.js"
import { Tree, sizeOf } from "./tree.js"

const $ = id => document.getElementById(id)
const MOST_KEPT = 128 << 20
const MOST_TRIAL = 64 << 20
const EXAMPLE = "reef.img"
const SPARE_BOOT = 6 * 512
const WHOLE = 0
const LOOKS_LIKE_A_DISK = /\.(img|ima|image|vfd|flp|dsk|bin|raw|iso|dd|hdd)$/i

const atoll = await loadAtoll("atoll.wasm")
const disc = new Disc($("map"))
const narrow = matchMedia("(max-width: 44rem)")
const tree = new Tree($("tree"), id => {
  choose(id)
  if (narrow.matches && disk.chosen.kind === "file") $("map").scrollIntoView({ block: "start" })
})
let disk = null
let past = []

const plural = (n, one) => n.toLocaleString("en-US") + " " + (n === 1 ? one : one + "s")

function say(text, isBad = false) {
  $("said").textContent = text
  $("said").classList.toggle("bad", isBad)
  if (isBad) $("said").scrollIntoView({ block: "nearest" })
}

function show(image, name, { partition = anyPartition, select, isFresh = true } = {}) {
  let survey = atoll.survey(image, partition)
  const usable = survey.partitions.filter(slot => slot.width)
  for (const { slot } of partition === anyPartition ? usable : []) {
    if (!survey.volume) survey = atoll.survey(image, slot)
  }
  if (!survey.volume) throw new Error(survey.error)
  const { volume } = survey
  disk = { image, name, partition: survey.slot || anyPartition, start: survey.start, volume, chosen: null }
  document.body.classList.add("live")
  $("label").textContent = volume.label || name
  $("shape").textContent = `FAT${volume.bits}, ${sizeOf(volume.sectors * volume.sectorBytes)}, clusters of ${sizeOf(volume.sectorBytes * volume.sectorsPerCluster)}`
  $("partitions").hidden = usable.length < 2
  $("partition").replaceChildren(...usable.map(slot => new Option(`Partition ${slot.slot}, FAT${slot.width}`, slot.slot)))
  if (survey.slot) $("partition").value = survey.slot
  disc.show(volume)
  tree.show(volume.entries, isFresh)
  $("undo").hidden = !past.length
  showHealth()
  const first = volume.entries.find(entry => entry.path === select) ??
    volume.entries.reduce((best, entry) => entry.kind === "file" && entry.runs > (best?.runs ?? 0) ? entry : best, null) ??
    volume.entries[0]
  choose(first?.id ?? null)
  idle()
}

function showHealth() {
  const { problems, files, directories } = disk.volume
  const bad = problems.filter(problem => !problem.harmless)
  const listed = bad.length ? bad : problems
  $("health").textContent = bad.length ? plural(bad.length, "problem") + " found"
    : files + directories ? `No damage in ${plural(files, "file")} and ${plural(directories, "folder")}` : "No damage"
  $("problems").replaceChildren(...listed.slice(0, 50).map(problem => {
    const item = document.createElement("li")
    item.textContent = problem.text
    return item
  }))
  $("problems").hidden = !listed.length
  $("tool").classList.toggle("damaged", bad.length > 0)
  $("scratch").hidden = bad.length > 0 || disk.name !== EXAMPLE
  $("repairs").replaceChildren(...(bad.length ? repairs(bad.length) : []))
}

function repairs(before) {
  if (disk.image.length > MOST_TRIAL) return [line("span", "This page repairs images up to 64 MB. For larger ones there is atoll repair on the command line.")]
  const ways = [
    ["Restore from the second table", { edit: "repair_table", trusted: 2 }],
    ["Restore from the first table", { edit: "repair_table", trusted: 1 }],
    ["Restore the boot sector", { edit: "repair_boot", trusted: disk.volume.backup * disk.volume.sectorBytes }],
    ["Renew the spare boot sector", { edit: "repair_boot", trusted: 0 }],
    ["Count free clusters again", { edit: "repair_counts" }],
    ["Collect lost clusters in /Found", { edit: "reconnect", path: "/Found" }]
  ]
  const found = []
  for (const [label, change] of ways) {
    const trial = disk.image.slice()
    try {
      atoll.edit(trial, change, undefined, disk.partition)
      const left = atoll.survey(trial, disk.partition).volume.problems.filter(problem => !problem.harmless).length
      if (left >= before) continue
      const button = document.createElement("button")
      button.textContent = label
      button.onclick = () => apply([change], undefined, "Repaired")
      found.push(button)
    } catch {
      continue
    }
  }
  return found
}

const runsOf = entry => disc.runs.get(entry.id) ?? []

function contentOf(entry) {
  const { image, start, volume } = disk
  return runsOf(entry).map(run => {
    const at = start + run.start * volume.sectorBytes
    return image.subarray(at, at + run.bytes)
  })
}

function clusterOf(sector) {
  const { dataStart, sectorsPerCluster } = disk.volume
  return 2 + (sector - dataStart) / sectorsPerCluster
}

function choose(id) {
  const entry = disk.volume.entries.find(entry => entry.id === id)
  disk.chosen = entry ?? null
  disc.select(id)
  tree.select(id)
  $("chosen").hidden = !entry
  if (!entry) return
  const isFile = entry.kind === "file"
  const pieces = runsOf(entry)
  $("path").textContent = entry.path.split("/").at(-1)
  const amount = isFile ? sizeOf(entry.size) : "Folder"
  const where = pieces.length ? `${plural(entry.clusters, "cluster")}, ${pieces.length > 1 ? "split into " + pieces.length.toLocaleString("en-US") + " pieces" : "in one piece"}` : "no clusters"
  $("facts").replaceChildren(line("span", `${amount}, ${where}`), line("span", detailsOf(entry)))
  $("pieces").replaceChildren(...pieces.slice(0, 60).map(run => {
    const item = document.createElement("li")
    const first = clusterOf(run.start)
    const last = first + run.count / disk.volume.sectorsPerCluster - 1
    item.textContent = first === last ? first : first + " to " + last
    return item
  }))
  $("save-file").hidden = $("preview").hidden = !isFile
  $("preview").replaceChildren()
  if (!isFile) return
  const parts = contentOf(entry)
  const blob = new Blob(parts)
  if (blob.size < entry.size) $("facts").append(line("strong", `Only ${sizeOf(blob.size)} of it can be reached`))
  const preview = previewOf(blob, headOf(parts, 1 << 16), entry.path.split("/").at(-1), blob.size === entry.size)
  if (preview) $("preview").append(preview)
}

function detailsOf({ modified, flags }) {
  const marks = { R: "read-only", H: "hidden", S: "system" }
  const time = Date.parse(modified + "Z")
  const day = Number.isNaN(time) ? "No date" : new Date(time).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
  return [day, ...Object.keys(marks).filter(mark => flags.includes(mark)).map(mark => marks[mark])].join(", ")
}

function headOf(parts, most) {
  const head = new Uint8Array(Math.min(most, parts.reduce((sum, part) => sum + part.length, 0)))
  let at = 0
  for (const part of parts) {
    if (at === head.length) break
    const piece = part.subarray(0, head.length - at)
    head.set(piece, at)
    at += piece.length
  }
  return head
}

function save(blob, name) {
  const link = document.createElement("a")
  link.href = URL.createObjectURL(blob)
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}

function keep() {
  const { image, name, partition, chosen } = disk
  past = [...past, { image, name, partition, select: chosen?.path }]
  while (past.length > 1 && past.reduce((sum, { image }) => sum + image.length, 0) > MOST_KEPT) past = past.slice(1)
}

function load(image, name) {
  const before = past
  if (past.length) keep()
  try {
    show(image, name)
  } catch (error) {
    past = before
    throw error
  }
}

function apply(changes, content, done, select = disk.chosen?.path, about = "") {
  let image
  try {
    image = disk.image.slice()
    for (const change of changes) atoll.edit(image, change, content, disk.partition)
  } catch ({ message }) {
    say(message.includes(about) ? message : about + ": " + message, true)
    return false
  }
  keep()
  show(image, disk.name, { partition: disk.partition, select, isFresh: false })
  say(done)
  return true
}

const folderOfChoice = () => {
  const entry = disk.chosen
  if (!entry) return ""
  return entry.kind === "dir" ? entry.path : entry.path.slice(0, entry.path.lastIndexOf("/"))
}

function datedLike({ lastModified }, path) {
  const time = new Date(lastModified)
  if (time.getFullYear() < 1980 || time.getFullYear() > 2107) return []
  const two = n => String(n).padStart(2, "0")
  const day = [time.getFullYear(), two(time.getMonth() + 1), two(time.getDate())].join("-")
  const clock = [time.getHours(), time.getMinutes(), time.getSeconds()].map(two).join(":")
  return [{ edit: "set", path, attributes: null, at: day + "T" + clock }]
}

async function add(files) {
  const folder = folderOfChoice()
  let added = 0
  for (const file of files) {
    const path = folder + "/" + file.name
    const content = await bytesOf(file)
    if (!content) return say(file.name + " cannot be read. Folders do not work here, only files.", true)
    const changes = [{ edit: "put", path, replace: false }, ...datedLike(file, path)]
    if (!apply(changes, content, "", path, file.name)) break
    added++
  }
  if (added === files.length) say(`Added ${added === 1 ? files[0].name : plural(added, "file")} to ${folder || "the disk"}`)
}

const bytesOf = file => file.arrayBuffer().then(buffer => new Uint8Array(buffer), () => null)

async function open(file) {
  say("Reading " + file.name)
  const image = await bytesOf(file) ?? new Uint8Array()
  try {
    load(image, file.name)
    say("Opened " + file.name)
  } catch (error) {
    if (isRescued(image)) {
      load(image, file.name)
      say("The boot sector was lost. This is the disk with its spare copy in place.")
    } else if (!disk || LOOKS_LIKE_A_DISK.test(file.name)) say(`${file.name}: ${error.message}`, true)
    else await add([file])
  }
}

function isRescued(image) {
  try {
    atoll.edit(image, { edit: "repair_boot", trusted: SPARE_BOOT }, undefined, WHOLE)
    return true
  } catch {
    return false
  }
}

async function example() {
  const packed = await fetch("reef.img.gz")
  const image = await new Response(packed.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
  show(new Uint8Array(image), EXAMPLE, { select: "/Charts/Whole atoll.bmp" })
}

function scratch() {
  const image = disk.image.slice()
  const { reserved, sectorBytes, tableSectors } = disk.volume
  const from = disk.start + reserved * sectorBytes
  const length = Math.min(sectorBytes, tableSectors * sectorBytes)
  for (let at = 200; at < length; at++) image[from + at] = (at * 73 + 41) & 255
  keep()
  show(image, disk.name, { partition: disk.partition, select: disk.chosen?.path, isFresh: false })
  say("Part of the first allocation table is now noise, in this copy only")
}

function idle() {
  const { volume } = disk
  const free = volume.free * volume.sectorBytes * volume.sectorsPerCluster
  $("hub").className = "hub water"
  $("hub").replaceChildren(line("strong", sizeOf(free)), line("span", "free"))
}

function line(tag, text) {
  const line = document.createElement(tag)
  line.textContent = text
  return line
}

disc.addEventListener("pick", event => choose(event.detail))
disc.addEventListener("point", event => {
  if (event.detail === null) return idle()
  const [place, what] = disc.describe(event.detail)
  $("hub").className = "hub"
  $("hub").replaceChildren(line("strong", what), line("span", place))
})

$("open").onchange = event => {
  const [file] = event.target.files
  if (file) open(file)
  event.target.value = ""
}
$("add").onchange = async event => {
  await add([...event.target.files])
  event.target.value = ""
}
$("partition").onchange = event => {
  const { value } = event.target
  try {
    show(disk.image, disk.name, { partition: Number(value) })
  } catch (error) {
    event.target.value = disk.partition
    say(`Partition ${value}: ${error.message}`, true)
  }
}
$("scratch").onclick = scratch
$("undo").onclick = () => {
  const { image, name, partition, select } = past.at(-1)
  const isSame = name === disk.name
  past = past.slice(0, -1)
  show(image, name, { partition, select, isFresh: !isSame })
  say(isSame ? "Undone" : "Back to " + name)
}
$("remove").onclick = () => {
  const { path } = disk.chosen
  apply([{ edit: "remove", path }], undefined, "Removed " + path, path.slice(0, path.lastIndexOf("/")))
}
$("save-file").onclick = () => save(new Blob(contentOf(disk.chosen)), disk.chosen.path.split("/").at(-1))
$("save").onclick = () => save(new Blob([disk.image]), disk.name)
$("new").onclick = () => {
  $("blank").returnValue = ""
  $("blank").showModal()
}
$("blank").onclose = () => {
  if ($("blank").returnValue !== "make") return
  const label = $("blank-label").value.trim()
  try {
    load(atoll.format($("blank-size").value, label), (label || "disk").toLowerCase() + ".img")
    say("An empty disk. Drop files on it.")
  } catch (error) {
    say(`"${label}" is no label: ${error.message}`, true)
  }
}
$("explore").onclick = event => {
  const page = window.open("explore/")
  if (!page) return
  event.preventDefault()
  const { image, name, partition } = disk
  addEventListener("message", function hand(message) {
    if (message.source !== page || message.origin !== location.origin) return
    page.postMessage({ image, name, partition }, location.origin)
    removeEventListener("message", hand)
  })
}

addEventListener("dragover", event => {
  if (!event.dataTransfer.types.includes("Files")) return
  event.preventDefault()
  $("tool").classList.add("dropping")
})
addEventListener("dragleave", event => event.relatedTarget || $("tool").classList.remove("dropping"))
addEventListener("drop", async event => {
  event.preventDefault()
  $("tool").classList.remove("dropping")
  const files = [...event.dataTransfer.files]
  if (files.length === 1) await open(files[0])
  else if (files.length) await add(files)
})

if (!disk) await example().catch(error => say("The example disk did not load: " + error.message, true))
