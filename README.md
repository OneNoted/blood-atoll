# Atoll

A FAT disk image workshop in Blood. Build, inspect and check portable filesystems in regular files.

## Build

Install [mise](https://mise.jdx.dev/) and review [mise.toml](mise.toml). Mise builds the pinned [Transfusion](https://github.com/AfkaraLP/transfusion) interpreter once and shares it between projects.

```sh
mise trust
mise install
mise run test
mise run run -- --help
```

For focused command lists use `mise run run -- help inspect` or choose `build`, `edit`, `sectors`, `export` or `recovery`.

## Build the buoy logger disk

```sh
mise run run -- preview examples/buoy/buoy.atoll
mise run run -- build examples/buoy/buoy.atoll buoy.img
mise run run -- verify examples/buoy/buoy.atoll buoy.img
mise run run -- sector buoy.img 64
```

The [deployment manifest](examples/buoy/buoy.atoll) puts a startup record at sector 64 and reserves two bad clusters. The [deployment guide](docs/releases/v0.7.0.md) covers tab-separated fields, source restrictions and placement rules.

To read the pinned startup frame using the [C99 example](examples/buoy/reader.c), export the index and compile it alongside the reader. See the [firmware guide](docs/releases/v0.9.0.md) for the sector callback and memory limits.

```sh
mise run run -- firmware examples/buoy/buoy.atoll station.h
cc -std=c99 -I. examples/buoy/reader.c -o buoy-reader
./buoy-reader <buoy.img >start.txt
cmp examples/buoy/frame.txt start.txt
```

## Explore an image offline

```sh
mise run run -- view buoy.img buoy.html --embed
mise run run -- view buoy.img selected.html --include=/START.TXT
mise run run -- snapshot buoy.img inventory.json
mise run run -- range buoy.img /START.TXT 7 10
```

Open the HTML file locally to search names, inspect extents and jump between file bytes and physical sectors. Run the exporter from this repository root. The [explorer guide](docs/releases/v0.12.0.md) covers controls and the [JSON schema](docs/snapshot.md) describes the standalone index. Both formats default to metadata only. **Full embedding includes free space, deleted records and slack.** Use it only on images you can disclose in full.

## Make a blank image

```sh
mise run run -- format floppy:1440 blank.img --label=WORK
mise run run -- plan fat16:32 --cluster=2048 --align=16 --slots=1024
mise run run -- format fat16:32 board.img --cluster=2048 --align=16 --slots=1024 --label=BOARD --id=00000042
mise run run -- regions board.img
```

For FAT32 inspection, formatting and extraction, see the [FAT32 guide](docs/releases/v0.8.0.md). Use `fat32:MIB` with 34 through 512 MiB. All three families support edits, manifests and firmware indexes.

Choose `floppy:KIB` with 360, 720, 1200, 1440 or 2880 KiB, or `fat16:MIB` with 4 through 512 MiB. The [format guide](docs/releases/v0.2.0.md) covers alignment, clusters and table sizing. All profiles create nonbootable files with deterministic contents.

## Populate a copy

```sh
mise run run -- mkdir blank.img /docs folder.img
mise run run -- put folder.img /docs/notes.txt README.md ready.img
mise run run -- check ready.img
mise run run -- tree ready.img
mise run run -- get ready.img /docs/notes.txt copy.txt
cmp README.md copy.txt
```

Every edit creates a complete new image. Use `replace` with the same arguments as `put` to update an existing file. Use `remove IMAGE /PATH OUT` for a file or empty folder. See the [editing guide](docs/releases/v0.3.0.md) for allocation and free-space behavior. Use the [names and moves guide](docs/releases/v0.4.0.md) to work with long filenames, Unicode labels for files and directories, or DOS aliases.

```sh
mise run run -- move ready.img /docs "/Field notes" renamed.img
mise run run -- tree renamed.img
```

## Move a collection between disk sizes

```sh
mise run run -- estimate ready.img fat32:64
mise run run -- repack ready.img fat32:64 compact.img
mise run run -- compare ready.img compact.img
```

Every live file becomes contiguous. The [migration guide](docs/releases/v0.10.0.md) covers metadata, extent limits and the `--files` comparison mode. Repacking relocates pinned files. Use the original deployment manifest for hardware that expects fixed offsets.

## Inventory and tag a build

```sh
mise run run -- set ready.img /docs/notes.txt marked.img --at=2024-02-29T11:03:05.67 --attr=+R-A
mise run run -- stat marked.img /docs/notes.txt
mise run run -- volume marked.img release.img --label=RELEASE --id=0123ABCD
mise run run -- inventory release.img
```

See the [metadata guide](docs/releases/v0.5.0.md) for timestamp precision, read-only flags and label changes.

## Examine an image

Work in a trusted directory with stable regular files. Use a copy of the complete volume starting at its boot sector. Leave the image unmounted and unchanged while a command runs. To try the tools without an existing disk, create a floppy with dosfstools and put a file on it with mtools.

```sh
mkfs.fat -C -n WORK work.img 1440
mcopy -i work.img README.md ::/NOTES.TXT
mise run run -- info work.img
mise run run -- space work.img
mise run run -- check work.img
mise run run -- tree work.img
mise run run -- extents work.img /NOTES.TXT
mise run run -- get work.img /NOTES.TXT recovered.txt
cmp README.md recovered.txt
```

All image reads use bounded offsets. Atoll rejects symlinks at the input filename and refuses to replace output files. A failed write can leave an incomplete new file. Exit status 2 means invalid arguments, inconsistent media or an unsupported feature. Status 3 means an I/O failure.

## Import a padded or partitioned image file

```sh
mise run run -- volumes disk.img --check
mise run run -- import disk.img 1 selected.img
mise run run -- tree selected.img
```

Choose the actual slot from the report. Slot 0 identifies a volume at byte zero, and slots 1 through 4 identify MBR primary partitions. The [import guide](docs/releases/v0.13.0.md) covers padding, boundaries and unsupported layouts.

## Diagnose a damaged copy

Start with `audit IMAGE` to check conflicting allocation tables independently. Use `boots IMAGE` if a FAT32 primary header is unreadable, or `lost IMAGE` to classify unreachable chains on a volume with a valid live tree. See the [recovery guide](docs/releases/v0.11.0.md) before restoring a mirror or exporting lost chains. Raw recovery can expose unrelated slack bytes.

## Trace physical reads

```sh
mise run run -- fragment ready.img
mise run run -- fit ready.img 8192
mise run run -- map ready.img 19 32
mise run run -- sector ready.img 33
mise run run -- hex ready.img 0 0 64
mise run run -- slice ready.img 1 9 allocation.bin
```

Sector numbers start at zero. `map` takes an optional start and count in sectors. `hex` takes an optional byte offset and length inside one sector. The [sector guide](docs/releases/v0.6.0.md) explains ownership, fragmentation and raw extracts.

## Limits

| Resource | Accepted range |
| --- | --- |
| Image | Whole FAT12, FAT16 or FAT32 volume up to 512 MiB |
| Container import | Padded volume or classic MBR primary, entire image up to 512 MiB |
| Logical sector | 512, 1024, 2048 or 4096 bytes |
| Cluster | Power of two sectors, up to 32 KiB |
| Allocation tables | One or two identical copies, at most 1 MiB each |
| FAT32 | Mirrored, 65,525 to 262,142 clusters, root up to 2 MiB |
| Entries | 8192 active files and subdirectories combined |
| Subdirectory space | 2 MiB each, 8 MiB total |
| Paths | Absolute, Unicode or DOS code page 850 aliases, up to 32 components and 1024 UTF-8 bytes |

The checker verifies allocation, directory links and VFAT name sequences. It skips deleted records. Boot code and file content are never executed. Atoll never writes partition tables, accesses raw devices or mounts filesystems.

## Interoperability

Run `mise run snapshots` to verify JSON contents and file ranges. Run `mise run atlas` with Chromium available as `chromium` or set the `CHROMIUM` executable path for offline browser tests. Run `mise run maps` for a Python cross-check of every sector, including bad clusters and slack.

With `mkfs.fat`, `fsck.fat`, `mdir`, `mattrib`, `mmd`, `mcopy` and `mdel` on PATH, run `mise run interop` to build disposable volumes, verify used space and reconstruct fragmented files from the reported byte offsets. Run `mise run formats` for the reverse direction, including eight fresh images populated by mtools. Run `mise run edits` for full-volume replacement and fragmented subdirectory checks. Run `mise run names` with a UTF-8 locale for multilingual directory moves and VFAT encoding checks. Run `mise run metadata` for directory attributes, labels and timestamps. Run `mise run deploy` for deterministic builds, a fragmented FAT16 payload and seven deliberate byte mismatches. Run `mise run wide` for FAT32 inspection and formatting, and `mise run wide-edits` for FAT32 changes and pinned deployments. Run `mise run repack` for cross-width migrations and byte comparisons. Run `mise run recovery` to check damaged mirrors and orphan recovery. Run `mise run containers` to exercise padded files and MBR primary imports. With a C99 compiler, `mise run firmware` compiles and exercises a sector reader against built images.

[Release notes](docs/releases/)
