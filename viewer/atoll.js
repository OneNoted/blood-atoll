const encoder = new TextEncoder()
const decoder = new TextDecoder()
const MISSING = 0xffffffff

export const anyPartition = 0xffffffff

export async function loadAtoll(url) {
  const response = await fetch(url)
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer())
  return new Atoll(instance.exports)
}

const written = bytes => ({ bytes })

export class Atoll {
  constructor(library) {
    this.library = library
    library.__wasm_call_ctors?.()
  }

  survey(image, partition = anyPartition) {
    return this.answer("atoll_survey", [image, partition])
  }

  read(image, path, partition = anyPartition) {
    return this.call("atoll_read", [image, partition, encoder.encode(path)], 1 << 16)
  }

  edit(image, change, content = new Uint8Array(), partition = anyPartition) {
    return this.answer("atoll_edit", [written(image), partition, encoder.encode(JSON.stringify(change)), content], 1 << 12)
  }

  format(profile, label = "", serial = null) {
    const bytes = this.withBytes([encoder.encode(profile)], args => this.library.atoll_blank_bytes(...args)) >>> 0
    if (!bytes) throw new Error(profile + " is no volume")
    const image = new Uint8Array(bytes)
    this.answer("atoll_format", [written(image), encoder.encode(JSON.stringify({ profile, label, serial }))], 1 << 12)
    return image
  }

  compare(first, second) {
    return this.answer("atoll_compare", [first, second])
  }

  answer(name, inputs, room = 1 << 20) {
    const reply = JSON.parse(decoder.decode(this.call(name, inputs, room)))
    if (reply.error && !reply.partitions) throw new Error(reply.error)
    return reply
  }

  call(name, inputs, room) {
    const reply = new Uint8Array(room)
    const size = this.withBytes([...inputs, written(reply)], args => this.library[name](...args)) >>> 0
    if (size === MISSING) return null
    return size > room ? this.call(name, inputs, size) : reply.subarray(0, size)
  }

  withBytes(inputs, use) {
    const { memory, blood_alloc, blood_free } = this.library
    const held = []
    const args = []
    try {
      for (const input of inputs) {
        if (typeof input === "number") {
          args.push(input)
          continue
        }
        const bytes = input.bytes ?? input
        const size = Math.max(bytes.length, 1)
        const at = blood_alloc(size, 16) >>> 0
        if (!at) throw new Error("not enough memory for this image")
        held.push({ bytes, at, size, returns: bytes !== input })
        args.push(at, bytes.length)
      }
      for (const { bytes, at } of held) new Uint8Array(memory.buffer, at, bytes.length).set(bytes)
      const result = use(args)
      for (const { bytes, at, returns } of held) {
        if (returns) bytes.set(new Uint8Array(memory.buffer, at, bytes.length))
      }
      return result
    } finally {
      for (const { at, size } of held) blood_free(at, size)
    }
  }
}
