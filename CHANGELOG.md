# Changelog

## 0.14.0

Atoll now builds with Blood itself.

- A [web page](https://onenoted.github.io/blood-atoll/) opens, edits, checks and repairs disk images and shows which clusters a file sits in. Nothing is uploaded.
- Damaged volumes open. `check` names every problem instead of the first one, and `list`, `get`, `extents` and `view` work as far as a file can be followed.
- If the boot sector of a FAT32 volume is lost, Atoll says where the spare one is. The web page opens such an image with the spare one in place.
- A volume that was not unmounted, but is in order, can be changed. That mark is a note now, not damage.
- Every command works on the partitions of a disk image with `--partition N`, and finds the volume by itself if there is only one. Changes go into a copy of the whole image.
- `compare` lists all differences instead of the first one.
- Without a name for the output, every changing command only says what it would do.
- Images may be larger than 512 MiB, tables larger than 1 MiB, and a volume can hold 65,536 files and folders.
- The library works on bytes and can be used from Blood and, as WebAssembly, from JavaScript.
- The snapshot JSON has a new schema, `atoll/2`, with Base64 instead of hex and a list of problems.
- Commands that moved: `plan`, `preview` and `estimate` are `format`, `build` and `repack` without an output. `replace` is `put --replace`, `tree` and `inventory` are `list` and `list --long`, `space` and `regions` are part of `info`, `hex` is `sector`, `range` is `get` or `extents` with `--from` and `--length`, `headers` and `boots` are `audit`, `restore` is `repair`, `volume` is `label`, `fragment` is `fragments`. `view --embed` is `--all`.
- `audit` ends with status 1 when it finds damage, and `compare` with 1 instead of 2 when the images differ.
- Gone: `fit`, `help TOPIC`, and looking for a boot sector at any byte.

## Earlier versions

- 0.13.0: import of volumes from MBR partitions and padded images.
- 0.12.0: an offline explorer in one HTML file, JSON snapshots and byte ranges.
- 0.11.0: audit, repair of tables and boot sectors, lost chains.
- 0.10.0: moving all files to a volume of another size, and comparing volumes.
- 0.9.0: editing and building FAT32, C headers for firmware.
- 0.8.0: FAT32, reading and formatting.
- 0.7.0: manifests with pinned files and bad clusters.
- 0.6.0: sector maps, fragmentation and raw sectors.
- 0.5.0: times, attributes, labels and serial numbers.
- 0.4.0: long names, moving and renaming.
- 0.3.0: adding, replacing and removing files in a copy.
- 0.2.0: formatting floppies and FAT16 volumes.
- 0.1.0: reading, checking and extracting from FAT12 and FAT16.
