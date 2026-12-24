import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { extname, join } from "node:path"
import { pathToFileURL } from "node:url"
import { inspectBrowser } from "./browser.mjs"

const root = mkdtempSync(join(tmpdir(), "atoll-"))
const path = name => join(root, name)
const local = name => pathToFileURL(path(name)).href
const atoll = (...args) => execFileSync("build/atoll", args, { encoding: "utf8" })
const secret = Buffer.from("unrelated unused sector bytes")
const types = {
  ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".wasm": "application/wasm",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".woff2": "font/woff2"
}

function writePages() {
  const image = path("station.img")
  atoll("build", "examples/buoy/buoy.atoll", image)
  const frame = readFileSync("examples/buoy/frame.txt")
  const data = readFileSync(image)
  secret.copy(data, 64 * 512 + frame.length + 1)
  secret.copy(data, 290 * 512)
  writeFileSync(image, data)
  for (const [mode, flags] of [["metadata", []], ["full", ["--all"]], ["selected", ["--include", "/start.txt"]]]) {
    atoll("view", image, path(mode + ".html"), ...flags)
    const markup = readFileSync(path(mode + ".html"), "utf8")
    const json = markup.match(/<script type="application\/json" id="volume">(.*?)<\/script>/s)[1]
    assert.equal(json, atoll("snapshot", image, ...flags).trimEnd())
    const { entries, image: pieces, sectors, sectorBytes } = JSON.parse(json)
    const included = entries.filter(entry => entry.content !== undefined)
    assert.deepEqual(included.map(entry => entry.path), mode === "selected" ? ["/START.TXT"] : [])
    if (mode === "selected") assert.deepEqual(Buffer.from(included[0].content, "base64"), frame)
    if (mode === "full") {
      const copy = Buffer.alloc(sectors * sectorBytes)
      for (const piece of pieces) Buffer.from(piece.data, "base64").copy(copy, piece.start * sectorBytes)
      assert.deepEqual(copy, data)
    } else assert(!pieces)
  }
}

async function exploreOffline({ open, evaluate, call }) {
  await open(local("full.html"))
  assert.equal(await evaluate('document.querySelector("#go").value'), "64")
  assert.equal(await evaluate('document.querySelectorAll(".node").length'), 5)
  assert.equal(await evaluate('document.querySelectorAll(".cell").length'), 128)
  assert.equal(await evaluate('document.querySelector(".cell.active").dataset.kind'), "file")
  await evaluate('document.querySelector("[data-tab=hex]").click()')
  assert.match(await evaluate('document.querySelector(".hex").textContent'), /BUOY\/1/)
  await evaluate('document.querySelector("[data-tab=entry]").click(); document.querySelector("#panel button").click()')
  assert.equal(await evaluate('document.querySelector("#go").value'), "19")
  assert.equal(await evaluate('document.querySelectorAll("mark").length'), 32)
  await evaluate('document.querySelector("#grid").focus()')
  await call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowRight" })
  assert.equal(await evaluate('document.querySelector("#go").value'), "20")
  await evaluate('document.querySelector("#fit").click()')
  assert.match(await evaluate('document.querySelector("#resolution").textContent'), /32 sectors/)
  assert.equal(await evaluate('document.querySelectorAll(".cell").length'), 90)
  await evaluate('document.querySelector("[data-id=\\"1\\"]").click(); document.querySelector("[data-tab=runs]").click()')
  assert.equal(await evaluate('document.querySelector("td button").textContent'), "33")
  await evaluate('document.querySelector("#query").value="calibration"; document.querySelector("#query").dispatchEvent(new Event("input"))')
  assert.equal(await evaluate('document.querySelectorAll(".node").length'), 1)
  assert.match(await evaluate('document.querySelector(".node").textContent'), /Calibration/)
  await evaluate('document.querySelector("#query").value=""; document.querySelector("#filter").value="included"; document.querySelector("#filter").dispatchEvent(new Event("change"))')
  assert.equal(await evaluate('document.querySelectorAll(".node").length'), 3)
  await open(local("selected.html"), 375, 860)
  assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  await evaluate('document.querySelector("#fileByte").value="7"; document.querySelector(".locate button").click()')
  assert.equal(await evaluate('document.querySelector("mark").textContent'), "73")
  assert.match(await evaluate('document.querySelector(".hex").textContent'), /··/)
  await evaluate('document.querySelector("[data-sector=\\"1\\"]").click()')
  assert.match(await evaluate('document.querySelector("#panel").textContent'), /outside/)
  await open(local("metadata.html"))
  await evaluate('document.querySelector("[data-tab=hex]").click()')
  assert.match(await evaluate('document.querySelector("#panel").textContent'), /metadata only/)
  console.log("Offline pages: navigation, extents, search, filters, byte highlights and 375 pixels")
}

async function choose({ call }, file, selector = ".open input") {
  const { root: { nodeId } } = await call("DOM.getDocument")
  const input = await call("DOM.querySelector", { nodeId, selector })
  await call("DOM.setFileInputFiles", { nodeId: input.nodeId, files: [file] })
}

const press = id => `document.getElementById("${id}").click()`
const text = id => `document.getElementById("${id}").textContent`

async function editLive(browser, url) {
  const { open, evaluate, until } = browser
  await open(url)
  await until('document.body.classList.contains("live")')
  assert.equal(await evaluate(text("label")), "REEF 1996")
  assert.equal(await evaluate(text("path")), "Whole atoll.bmp")
  assert.equal(await evaluate('document.querySelectorAll("#pieces li").length'), 7)
  await until('document.querySelector("#preview img").naturalWidth === 360')
  await evaluate(press("scratch"))
  assert.match(await evaluate(text("health")), /problems found/)
  assert.match(await evaluate(text("facts")), /can be reached/)
  await evaluate('document.querySelector("#repairs button").click()')
  assert.equal(await evaluate(text("health")), "No damage in 21 files and 5 folders")
  writeFileSync(path("Added by hand.txt"), "twelve terns\n".repeat(100))
  await choose(browser, path("Added by hand.txt"), "#add")
  await until(text("said") + '.startsWith("Added")')
  assert.equal(await evaluate(text("path")), "Added by hand.txt")
  assert.match(await evaluate('document.querySelector("#preview pre").textContent'), /^twelve terns/)
  await evaluate(press("remove"))
  assert.equal(await evaluate(text("health")), "No damage in 21 files and 5 folders")
  await evaluate(press("undo"))
  assert.equal(await evaluate(text("health")), "No damage in 22 files and 5 folders")
  await evaluate('document.getElementById("map").focus()')
  await browser.call("Input.dispatchKeyEvent", { type: "keyDown", key: "Home" })
  assert.equal(await evaluate('document.getElementById("map").getAttribute("aria-valuetext")'), "Sector 0, Boot sector")
  await evaluate(press("new"))
  await evaluate('document.getElementById("blank-label").value = "Card"; document.querySelector("#blank button").click()')
  await until(text("label") + ' === "CARD"')
  assert.equal(await evaluate('document.getElementById("scratch").hidden'), true)
  await evaluate(press("new"))
  await evaluate('document.getElementById("blank-label").value = "Second"')
  for (const type of ["keyDown", "keyUp"]) await browser.call("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 })
  await until('!document.getElementById("blank").open')
  assert.equal(await evaluate(text("label")), "CARD")
  await evaluate(press("undo"))
  assert.equal(await evaluate(text("health")), "No damage in 22 files and 5 folders")
  await choose(browser, path("disk.img"), "#open")
  await until(text("label") + ' === "BUOY 07"')
  assert.equal(await evaluate('document.getElementById("partitions").hidden'), false)
  await choose(browser, path("short.img"), "#open")
  await until(text("said") + ' === "Opened short.img"')
  await evaluate('document.getElementById("partition").value = "1"; document.getElementById("partition").dispatchEvent(new Event("change"))')
  assert.match(await evaluate(text("said")), /^Partition 1: .* are here$/)
  assert.equal(await evaluate('document.getElementById("partition").value'), "2")
  await choose(browser, path("headless.img"), "#open")
  await until(text("label") + ' === "SPARE"')
  assert.match(await evaluate(text("said")), /boot sector was lost/)
  await choose(browser, path("noise.img"), "#open")
  await until(text("said") + '.startsWith("noise.img: ")')
  for (const width of [360, 768]) {
    await open(url + "?" + width, width, 800)
    await until('document.body.classList.contains("live")')
    assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'), "scrolls sideways at " + width)
  }
  console.log("Landing page: example, damage and repair, adding, removing, undo, keyboard, new disk, partitions, a lost boot sector and noise")
}

function writeImages() {
  const image = readFileSync(path("station.img"))
  const damaged = Buffer.from(image)
  damaged[19 * 512 + 32] = 0xe5
  writeFileSync(path("damaged.img"), damaged)
  const disk = Buffer.concat([Buffer.alloc(64 * 512), image, damaged])
  disk.writeUInt16LE(0xaa55, 510)
  for (const [at, start] of [[446, 64], [462, 64 + 2880]]) {
    disk[at + 4] = 1
    disk.writeUInt32LE(start, at + 8)
    disk.writeUInt32LE(2880, at + 12)
  }
  writeFileSync(path("disk.img"), disk)
  disk.writeUInt32LE(2000, 446 + 12)
  writeFileSync(path("short.img"), disk)
  atoll("format", "fat32:34", path("card.img"), "--label", "SPARE")
  writeFileSync(path("headless.img"), readFileSync(path("card.img")).fill(0, 0, 512))
  writeFileSync(path("noise.img"), Buffer.from(Array.from({ length: 4096 }, (_, i) => i * i * 31 & 255)))
}

async function exploreLive(browser, url) {
  const { open, evaluate, until } = browser
  await open(url)
  await until('document.querySelector("#label").textContent === "BUOY 07"')
  await evaluate('document.querySelector("[data-tab=hex]").click()')
  assert.match(await evaluate('document.querySelector(".hex").textContent'), /BUOY\/1/)
  await choose(browser, path("damaged.img"))
  await until('document.querySelector(".open-message").textContent === "damaged.img"')
  assert.match(await evaluate('document.querySelector("#problems").textContent'), /3 clusters in use without belonging/)
  assert.equal(await evaluate('document.querySelector("#legend").textContent.includes("Lost")'), true)
  await choose(browser, path("disk.img"))
  await until('document.querySelector("select[aria-label=Partition]").value === "1"')
  await evaluate('document.querySelector("select[aria-label=Partition]").value = "2"; document.querySelector("select[aria-label=Partition]").dispatchEvent(new Event("change"))')
  assert.equal(await evaluate('document.querySelector("#problems").hidden'), false)
  writeFileSync(path("text.txt"), "no disk at all")
  await choose(browser, path("text.txt"))
  await until('/text.txt: not a FAT volume/.test(document.querySelector(".open-message").textContent)')
  console.log("Sector explorer: example, dropped image, damage, partitions and a file that is no image")
}

const server = createServer((request, response) => {
  const name = request.url.split("?")[0].replace("/blood-atoll/", "").replace(/(^|\/)$/, "$1index.html")
  try {
    const body = readFileSync(join("build/site", name))
    response.writeHead(200, { "content-type": types[extname(name)] ?? "application/octet-stream" }).end(body)
  } catch {
    response.writeHead(404).end()
  }
})

try {
  writePages()
  writeImages()
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve))
  await inspectBrowser(path("profile"), async browser => {
    await exploreOffline(browser)
    const url = `http://127.0.0.1:${server.address().port}/blood-atoll/`
    await exploreLive(browser, url + "explore/")
    await editLive(browser, url)
  })
} finally {
  server.close()
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}
