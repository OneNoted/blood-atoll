import { anyPartition, loadAtoll } from "../atoll.js"

const atoll = await loadAtoll("../atoll.wasm")
const mode = document.getElementById("mode")
const message = document.createElement("p")
const picker = document.createElement("label")
const input = document.createElement("input")
const partitions = document.createElement("select")

message.className = "open-message"
message.setAttribute("role", "status")
picker.className = "open"
picker.append("Open an image", input)
input.type = "file"
input.className = "visually-hidden"
partitions.setAttribute("aria-label", "Partition")
partitions.hidden = true
mode.before(partitions, picker)
document.querySelector("main").prepend(message)

let current = null

function show(image, name, partition = anyPartition) {
  const survey = atoll.survey(image, partition)
  current = { image, name }
  const usable = survey.partitions.filter(part => part.width)
  partitions.hidden = usable.length < 2
  partitions.replaceChildren(...usable.map(part => new Option("Partition " + part.slot + " · FAT" + part.width, part.slot)))
  if (!survey.volume && usable.length && partition === anyPartition) return show(image, name, usable[0].slot)
  message.textContent = survey.volume ? name : name + ": " + survey.error
  if (!survey.volume) return
  if (survey.slot) partitions.value = survey.slot
  showVolume(survey.volume, image.subarray(survey.start))
}

async function open(file) {
  message.textContent = "Reading " + file.name
  try {
    show(new Uint8Array(await file.arrayBuffer()), file.name)
  } catch (error) {
    message.textContent = file.name + ": " + error.message
  }
}

input.onchange = () => input.files[0] && open(input.files[0])
partitions.onchange = () => show(current.image, current.name, Number(partitions.value))
addEventListener("dragover", event => event.preventDefault())
addEventListener("drop", event => {
  event.preventDefault()
  if (event.dataTransfer.files[0]) open(event.dataTransfer.files[0])
})

async function example() {
  const sample = await fetch("buoy.img")
  show(new Uint8Array(await sample.arrayBuffer()), "Example: the disk of a buoy logger. Drop your own image anywhere on this page.")
}

if (opener) {
  addEventListener("message", ({ source, origin, data }) => {
    if (source === opener && origin === location.origin) show(data.image, data.name, data.partition)
  })
  opener.postMessage("ready", location.origin)
  setTimeout(() => current || example(), 1500)
} else await example()
