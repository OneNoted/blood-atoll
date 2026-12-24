# Atoll

A FAT disk image workshop in Blood. Build, inspect and check portable filesystems in regular files.

## Build

Install [Blood](https://blood-lang.org), then:

```sh
blood pkg update
mkdir -p build
blood build -o build/atoll
build/atoll --help
```

The commands below call the program `atoll`. An output is always a new file. Without a name for it, `format`, `build`, `repack` and every command that changes an image only show what they would do.

## Build the buoy logger disk

```sh
atoll build examples/buoy/buoy.atoll
atoll build examples/buoy/buoy.atoll buoy.img
atoll verify examples/buoy/buoy.atoll buoy.img
atoll sector buoy.img 64
```

The [deployment manifest](examples/buoy/buoy.atoll) puts a startup record at sector 64 and reserves two bad clusters. The [deployment guide](docs/releases/v0.7.0.md) covers tab-separated fields, source restrictions and placement rules.

To read the pinned startup frame using the [C99 example](examples/buoy/reader.c), export the index and compile it alongside the reader. See the [firmware guide](docs/releases/v0.9.0.md) for the sector callback and memory limits.

```sh
atoll firmware examples/buoy/buoy.atoll station.h
cc -std=c99 -I. examples/buoy/reader.c -o buoy-reader
./buoy-reader <buoy.img >start.txt
cmp examples/buoy/frame.txt start.txt
```

## Explore an image offline

```sh
atoll view buoy.img buoy.html --all
atoll view buoy.img selected.html --include /START.TXT
atoll snapshot buoy.img inventory.json
atoll get buoy.img /START.TXT --from 7 --length 10
```

Open the HTML file locally to search names, inspect extents and jump between file bytes and physical sectors. The [explorer guide](docs/releases/v0.12.0.md) covers controls and the [JSON schema](docs/snapshot.md) describes the standalone index. Both formats default to metadata only. **`--all` includes free space, deleted records and slack.** Use it only on images you can disclose in full.

## Make a blank image

```sh
atoll format floppy:1440 blank.img --label WORK
atoll format fat16:32 --cluster 2048 --align 16 --slots 1024
atoll format fat16:32 board.img --cluster 2048 --align 16 --slots 1024 --label BOARD --id 00000042
atoll info board.img
```

For FAT32 inspection, formatting and extraction, see the [FAT32 guide](docs/releases/v0.8.0.md). Use `fat32:MIB` with 34 through 4095 MiB. All three families support edits, manifests and firmware indexes.

Choose `floppy:KIB` with 360, 720, 1200, 1440 or 2880 KiB, or `fat16:MIB` with 4 through 2047 MiB. The [format guide](docs/releases/v0.2.0.md) covers alignment, clusters and table sizing. All profiles create nonbootable files with deterministic contents.

## Populate a copy

```sh
atoll mkdir blank.img /docs folder.img
atoll put folder.img /docs/notes.txt README.md ready.img
atoll check ready.img
atoll list ready.img
atoll get ready.img /docs/notes.txt copy.txt
cmp README.md copy.txt
```

Every edit creates a complete new image. Use `put --replace` to update an existing file. Use `remove IMAGE /PATH OUT` for a file or empty folder. See the [editing guide](docs/releases/v0.3.0.md) for allocation and free-space behavior. Use the [names and moves guide](docs/releases/v0.4.0.md) to work with long filenames, Unicode labels for files and directories, or DOS aliases.

```sh
atoll move ready.img /docs "/Field notes" renamed.img
atoll list renamed.img
```

## Move a collection between disk sizes

```sh
atoll repack ready.img fat32:64
atoll repack ready.img fat32:64 compact.img
atoll compare ready.img compact.img
```

Every live file becomes contiguous. The [migration guide](docs/releases/v0.10.0.md) covers metadata, extent limits and the `--files` comparison mode. Repacking relocates pinned files. Use the original deployment manifest for hardware that expects fixed offsets.

## Inventory and tag a build

```sh
atoll set ready.img /docs/notes.txt marked.img --at 2024-02-29T11:03:05.67 --attr=+R-A
atoll stat marked.img /docs/notes.txt
atoll label marked.img release.img --label RELEASE --id 0123ABCD
atoll list release.img --long
```

See the [metadata guide](docs/releases/v0.5.0.md) for timestamp precision, read-only flags and label changes.

## Examine an image

Work in a trusted directory with stable regular files. Partitioned disk images work as well: `--partition N` chooses the volume. Leave the image unmounted and unchanged while a command runs. To try the tools without an existing disk, create a floppy with dosfstools and put a file on it with mtools.

```sh
mkfs.fat -C -n WORK work.img 1440
mcopy -i work.img README.md ::/NOTES.TXT
atoll info work.img
atoll check work.img
atoll list work.img
atoll extents work.img /NOTES.TXT
atoll get work.img /NOTES.TXT recovered.txt
cmp README.md recovered.txt
```

Atoll never replaces a file and removes an output that it could not finish. Exit status 1 means that `check`, `audit`, `compare` or `verify` found something, 2 that the request makes no sense for this image, and 3 that a file could not be read or written.

## Import a padded or partitioned image file

```sh
atoll volumes disk.img
atoll list disk.img --partition 1
atoll import disk.img selected.img --partition 1
```

Partitions 1 through 4 are the primary partitions of an MBR. Partition 0 is a volume that starts at byte zero, with padding behind it. The [import guide](docs/releases/v0.13.0.md) covers padding, boundaries and unsupported layouts.

## Diagnose a damaged copy

`check IMAGE` names every problem, and `list`, `get` and `view` work on damaged volumes as far as they can be read. `audit IMAGE` looks at both allocation tables and all boot sectors, `repair IMAGE OUT` with `--table N`, `--boot BYTE` or `--counts` writes the sound copy over the other one, and `lost IMAGE` lists chains that belong to no file. See the [recovery guide](docs/releases/v0.11.0.md) before restoring a mirror or exporting lost chains. Raw recovery can expose unrelated slack bytes.

## Trace physical reads

```sh
atoll fragments ready.img
atoll map ready.img --first 19 --count 32
atoll sector ready.img 33
atoll slice ready.img 1 9 allocation.bin
```

Sector numbers start at zero. The [sector guide](docs/releases/v0.6.0.md) explains ownership, fragmentation and raw extracts.

## Limits

| Resource | Accepted range |
| --- | --- |
| Image | FAT12, FAT16 or FAT32 volume, alone, padded or in a primary MBR partition |
| Logical sector | 512, 1024, 2048 or 4096 bytes |
| Cluster | Power of two sectors, up to 64 KiB |
| Allocation tables | One or two, mirrored |
| Entries | 65,536 files and folders, 65,536 slots in one folder |
| Paths | Absolute, Unicode or DOS code page 850 aliases, up to 32 components and 1024 UTF-8 bytes |

The checker verifies allocation, directory links and VFAT name sequences. It skips deleted records. Boot code and file content are never executed. Atoll never writes partition tables, accesses raw devices or mounts filesystems.

## Interoperability

`mise run oracle` needs `mkfs.fat`, `fsck.fat`, mtools and a C compiler. It reads images made by mkfs.fat and mtools, lets them judge images that Atoll made and changed, and compiles the C header. `mise run page` tries the offline and the live explorer in Chromium.

[Release notes](docs/releases/)
