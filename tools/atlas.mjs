import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { inspectBrowser } from "./browser.mjs"

const root = mkdtempSync(join(tmpdir(), "atoll-"))
const path = name => join(root, name)
const atoll = (...args) => execFileSync("transfusion", ["run", "--", ...args], { encoding: "utf8" })

function fixture() {
  const manifest = "examples/buoy/buoy.atoll"
  const image = path("station.img")
  atoll("build", manifest, image)
  const frame = readFileSync("examples/buoy/frame.txt")
  const data = readFileSync(image)
  const secret = Buffer.from("unrelated unused sector bytes")
  secret.copy(data, 64 * 512 + frame.length + 1)
  secret.copy(data, 290 * 512)
  writeFileSync(image, data)
  for (const [mode, flags] of [["metadata", []], ["full", ["--embed"]], ["selected", ["--include=/start.txt"]]]) {
    const file = path(mode + ".html")
    atoll("view", image, file, ...flags)
    atoll("snapshot", image, path("index" + mode), ...flags)
    const markup = readFileSync(file, "utf8")
    const json = markup.match(/<script type="application\/json" id="volume">(.*?)<\/script>/s)[1]
    assert.equal(json, readFileSync(path("index" + mode), "utf8"))
    const index = JSON.parse(json)
    assert.equal(index.schema, "atoll/1")
    assert.equal(index.entries[1].record, 9792)
    assert(!json.includes(image))
    assert.equal(index.entries[2].parent, 0)
    assert.equal(index.entries[3].parent, 1)
    assert.equal(!!index.image, mode === "full")
    assert.equal(!!index.payloads, mode === "selected")
    if (mode === "full") {
      const reconstructed = Buffer.alloc(index.sectors * index.sectorBytes)
      for (const [n, bytes] of Object.entries(index.image)) Buffer.from(bytes, "hex").copy(reconstructed, n * index.sectorBytes)
      assert.deepEqual(reconstructed, data)
    } else assert(!json.includes(secret.toString("hex").toUpperCase()))
    if (mode === "selected") assert.deepEqual(index.payloads, { 2: frame.toString("hex").toUpperCase() })
  }
  console.log("JSON metadata, selected file and complete sparse image match the source ranges")
}

async function exercise({ open, evaluate, call }) {
  await open(path("full.html"))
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
  await open(path("selected.html"), 375, 860)
  assert(await evaluate('document.documentElement.scrollWidth <= innerWidth'))
  await evaluate('document.querySelector("#fileByte").value="7"; document.querySelector(".locate button").click()')
  assert.equal(await evaluate('document.querySelector("mark").textContent'), "73")
  assert.match(await evaluate('document.querySelector(".hex").textContent'), /··/)
  await evaluate('document.querySelector("[data-sector=\\"1\\"]").click()')
  assert.match(await evaluate('document.querySelector("#panel").textContent'), /outside/)
  await open(path("metadata.html"))
  await evaluate('document.querySelector("[data-tab=hex]").click()')
  assert.match(await evaluate('document.querySelector("#panel").textContent'), /metadata only/)
  console.log("Chromium verified offline navigation, extents, search, byte highlights and mobile width")
}

try {
  fixture()
  await inspectBrowser(path("profile"), exercise)
} finally {
  rmSync(root, { recursive: true, force: true, maxRetries: 3 })
}
