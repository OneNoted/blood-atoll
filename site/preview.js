const MOST_PREVIEW = 32 << 20
const MOST_TEXT = 1 << 16
const PICTURES = { png: "image/png", jpg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", webp: "image/webp" }
const SOUNDS = { wav: "audio/wav", ogg: "audio/ogg", mp3: "audio/mpeg" }

const word = (bytes, at, length) => String.fromCharCode(...bytes.subarray(at, at + length))

function formatOf(bytes) {
  if (word(bytes, 0, 4) === "\x89PNG") return "png"
  if (word(bytes, 0, 3) === "\xff\xd8\xff") return "jpg"
  if (word(bytes, 0, 4) === "GIF8") return "gif"
  if (word(bytes, 0, 2) === "BM" && bytes[5] === 0) return "bmp"
  if (word(bytes, 0, 4) === "RIFF") return { WEBP: "webp", WAVE: "wav" }[word(bytes, 8, 4)]
  if (word(bytes, 0, 4) === "OggS") return "ogg"
  if (word(bytes, 0, 3) === "ID3") return "mp3"
}

function textOf(bytes) {
  const odd = bytes.reduce((sum, byte) => sum + (byte < 32 && ![9, 10, 12, 13, 26].includes(byte)), 0)
  if (odd > bytes.length / 200) return null
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes, { stream: true })
  } catch {
    return new TextDecoder("windows-1252").decode(bytes)
  }
}

function hexOf(bytes) {
  const rows = []
  for (let at = 0; at < bytes.length; at += 8) {
    const row = bytes.subarray(at, at + 8)
    const pairs = [...row].map(byte => byte.toString(16).padStart(2, "0")).join(" ").padEnd(23)
    rows.push(pairs + "  " + [...row].map(byte => byte > 31 && byte < 127 ? String.fromCharCode(byte) : ".").join(""))
  }
  return rows.join("\n")
}

let address = null

function addressOf(blob) {
  if (address) URL.revokeObjectURL(address)
  return address = URL.createObjectURL(blob)
}

function block(text, name, isProse = false) {
  const block = document.createElement("pre")
  block.classList.toggle("prose", isProse)
  block.textContent = text
  block.tabIndex = 0
  block.setAttribute("aria-label", "Start of " + name)
  return block
}

export function previewOf(blob, head, name, isWhole) {
  if (!blob.size) return null
  const format = isWhole && blob.size <= MOST_PREVIEW ? formatOf(head) : undefined
  if (PICTURES[format]) {
    const picture = new Image()
    picture.alt = name
    picture.src = addressOf(new Blob([blob], { type: PICTURES[format] }))
    picture.onerror = () => picture.replaceWith(block(hexOf(head.subarray(0, 256)), name))
    return picture
  }
  if (SOUNDS[format]) {
    const sound = document.createElement("audio")
    sound.controls = true
    sound.src = addressOf(new Blob([blob], { type: SOUNDS[format] }))
    return sound
  }
  const text = textOf(head.subarray(0, MOST_TEXT))
  return text === null ? block(hexOf(head.subarray(0, 512)), name) : block(text, name, true)
}
