# Atoll as a library

The command line and the web page are two thin layers over one Blood package, [`atoll/`](../atoll). It takes the bytes of an image and returns values. No function of it opens a file, prints or asks for the time.

## In Blood

Add it to a project, with the tag of a release in place of `v0.14.0` if there is a newer one:

```sh
blood pkg add github:OneNoted/blood-atoll@v0.14.0 --path atoll --name atoll
```

This program puts a text file on `reef.img` and saves the result as `new.img`:

```blood
namespace postcard

pub fn main() -> u8 needs { std.sys.Fs, std.sys.Stdio } {
    try {
        let image = std.sys.Fs.read("reef.img")?
        write_card(mut image)?
        std.sys.Fs.write("new.img", image)?
        0
    } catch {
        std.sys.IoError { .. } => 3,
        cause => {
            std.sys.Stdio.eprintln("$cause")
            1
        },
    }
}

priv fn write_card(mut image: Vec<u8>) fails { atoll.Error } {
    let volume = atoll.Volume.open(image) catch { cause => fail .Boot(cause) }
    let draft = volume.put("/Notes/Postcard.txt", std.bytes.of_str("Wish you were here\n"), .Add)?
    draft.apply(mut image)
}
```

What to know:

- `Volume.open` reads everything once: geometry, table, folders. It fails only if there is no usable boot sector. Any other damage ends up in `volume.faults`, a list of values that say what is wrong and where. `volume.is_sound()` tells whether there is none that matters.
- `put`, `make_folder`, `remove`, `move_entry`, `set`, `identify` and `reconnect` return a `Draft`: places in the volume and the bytes to write there. Apply it to the image in memory, or write only those places to a copy, as the command line does. After that, open the volume again.
- An edit needs a sound volume and fails with `.Damaged` otherwise. `atoll.repair` is the way out.
- For an image with partitions, `atoll.locate(image, .None)` finds the FAT volume, and `Volume.open` takes the slice between its `start` and `end()`.
- A new volume comes from a `Profile`, or from a `Manifest` with `place` and `draft`.

[`examples/reef/main.blood`](../examples/reef/main.blood) does most of this in under 100 lines. `blood map --sig 'atoll.*'` lists all signatures.

## In JavaScript

`mise run site` builds `build/site/atoll.wasm`. [`viewer/atoll.js`](../viewer/atoll.js) is the binding for it, an ES module without dependencies:

```js
import { loadAtoll } from "./atoll.js"

const atoll = await loadAtoll("atoll.wasm")
const disk = atoll.format("floppy:1440", "WORK")
atoll.edit(disk, { edit: "make_folder", path: "/docs" })
atoll.edit(disk, { edit: "put", path: "/docs/hello.txt", replace: false }, new TextEncoder().encode("hello"))
const { volume } = atoll.survey(disk)
console.log(volume.entries.map(entry => entry.path))
```

This prints `["/docs", "/docs/hello.txt"]`.

| Call | What it does |
| --- | --- |
| `survey(image, partition)` | Partitions and the whole volume in the form of [`atoll snapshot`](snapshot.md), also for damaged images |
| `read(image, path, partition)` | The bytes of a file, or `null` |
| `edit(image, change, content, partition)` | Changes the image in place, or throws and leaves it alone |
| `format(profile, label, serial)` | A new image |
| `compare(first, second)` | `differences`, a list of sentences |

Images are `Uint8Array`s. `partition` can be left out if only one partition holds a FAT volume.

A change is an object with the field `edit`:

| `edit` | Other fields |
| --- | --- |
| `put` | `path`, `replace` |
| `make_folder`, `remove`, `reconnect` | `path` |
| `move` | `path`, `to` |
| `set` | `path`, `attributes` such as `"+R-A"` or `null`, `at` such as `"2024-02-29T11:03:05"` or `null` |
| `label` | `label`, empty to clear it |
| `repair_table` | `trusted`: 1 or 2 |
| `repair_boot` | `trusted`: the byte where the good boot sector starts |
| `repair_counts` | none |
