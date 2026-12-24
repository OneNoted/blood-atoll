import { colorOf } from "./disc.js"

const PAGE = 200

export function sizeOf(bytes) {
  const units = ["bytes", "KB", "MB", "GB"]
  let unit = 0
  let amount = bytes
  while (amount >= 1024 && unit < units.length - 1) {
    amount /= 1024
    unit++
  }
  if (!unit) return bytes + (bytes === 1 ? "\u00a0byte" : "\u00a0bytes")
  return amount.toLocaleString("en-US", { maximumFractionDigits: amount < 10 ? 1 : 0 }) + "\u00a0" + units[unit]
}

export class Tree {
  constructor(home, choose) {
    this.home = home
    this.choose = choose
    this.open = new Set()
    home.addEventListener("keydown", event => this.key(event))
  }

  show(entries, fresh) {
    if (fresh) this.open.clear()
    this.entries = new Map(entries.map(entry => [entry.id, entry]))
    this.children = new Map()
    for (const entry of entries) {
      if (!this.children.has(entry.parent)) this.children.set(entry.parent, [])
      this.children.get(entry.parent).push(entry)
    }
    const compare = new Intl.Collator("en", { numeric: true }).compare
    for (const list of this.children.values()) {
      list.sort((a, b) => a.kind === b.kind ? compare(a.path, b.path) : a.kind === "dir" ? -1 : 1)
    }
    this.selected = null
    this.render()
  }

  render() {
    this.home.replaceChildren(this.children.has(0) ? this.list(0, PAGE) : this.note("Nothing on it yet"))
  }

  note(text) {
    const note = document.createElement("p")
    note.className = "note"
    note.textContent = text
    return note
  }

  list(parent, limit) {
    const list = document.createElement("ul")
    const children = this.children.get(parent) ?? []
    for (const entry of children.slice(0, limit)) list.append(this.row(entry))
    if (children.length > limit) {
      const more = document.createElement("button")
      more.className = "row rest"
      more.textContent = (children.length - limit).toLocaleString("en-US") + " more"
      more.onclick = () => list.replaceWith(this.list(parent, limit + 5 * PAGE))
      list.append(document.createElement("li"))
      list.lastChild.append(more)
    }
    return list
  }

  row(entry) {
    const item = document.createElement("li")
    const row = document.createElement("button")
    const chip = document.createElement("span")
    const name = document.createElement("span")
    row.className = "row " + entry.kind
    row.dataset.id = entry.id
    row.title = entry.path
    chip.className = "chip"
    chip.style.background = colorOf(entry)
    name.className = "name"
    name.textContent = entry.path.split("/").at(-1)
    row.append(chip, name)
    row.setAttribute("aria-current", entry.id === this.selected)
    item.append(row)
    if (entry.kind === "dir") {
      const isOpen = this.open.has(entry.path)
      row.setAttribute("aria-expanded", isOpen)
      if (isOpen) item.append(this.children.has(entry.id) ? this.list(entry.id, PAGE) : this.note("empty"))
    } else {
      const size = document.createElement("span")
      size.className = "size"
      size.textContent = sizeOf(entry.size)
      row.append(size)
    }
    row.onclick = () => {
      if (entry.kind === "dir") {
        if (this.open.has(entry.path)) this.open.delete(entry.path)
        else this.open.add(entry.path)
        item.replaceWith(this.row(entry))
        this.home.querySelector(`[data-id="${entry.id}"]`).focus()
      }
      this.choose(entry.id)
    }
    return item
  }

  select(id) {
    this.selected = id
    let parent = this.entries.get(id)?.parent
    let grew = false
    while (parent) {
      const folder = this.entries.get(parent)
      if (!this.open.has(folder.path)) grew = true
      this.open.add(folder.path)
      parent = folder.parent
    }
    if (grew) this.render()
    for (const row of this.home.querySelectorAll(".row[data-id]")) {
      row.setAttribute("aria-current", Number(row.dataset.id) === id)
    }
    const row = this.home.querySelector('[aria-current="true"]')
    if (!row) return
    const [top, bottom] = [row.offsetTop - this.home.offsetTop, row.offsetTop - this.home.offsetTop + row.offsetHeight]
    if (top < this.home.scrollTop) this.home.scrollTop = top - 8
    else if (bottom > this.home.scrollTop + this.home.clientHeight) this.home.scrollTop = bottom - this.home.clientHeight + 8
  }

  key(event) {
    const rows = [...this.home.querySelectorAll(".row")]
    const at = rows.indexOf(document.activeElement)
    const expanded = document.activeElement.getAttribute("aria-expanded")
    if (event.key === "ArrowDown") rows[at + 1]?.focus()
    else if (event.key === "ArrowUp") rows[at - 1]?.focus()
    else if (event.key === "ArrowRight" && expanded === "false") rows[at].click()
    else if (event.key === "ArrowLeft" && expanded === "true") rows[at].click()
    else return
    event.preventDefault()
  }
}
