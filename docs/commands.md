# Commands

`atoll --help` lists all commands, `atoll COMMAND --help` explains one. A few rules hold for all of them.

- **The image you open is never written to.** A command that changes something writes a complete new image, named last. Leave that name out, and `format`, `build`, `repack` and every changing command only say what they would do.
- **No file is ever overwritten.** If the output exists, the command stops.
- **Paths** start at the root of the volume, with or without the first slash: `/Charts/Whole atoll.bmp`. Upper and lower case are the same. The short DOS names work as well, also in the middle of a path: `/CHARTS~1/WHOLEA~1.BMP`.
- **Partitions** are found by themselves if only one holds a FAT volume. Otherwise choose one with `-p N`, see `atoll volumes`. `compare` uses the same number for the other image if that one holds several, too.
- **Tables** are aligned on a terminal and separated by tabs in a pipe.
- **Exit status**: 0 is fine, 1 means that `check`, `audit`, `compare` or `verify` found something, 2 that the request makes no sense for this image, 3 that a file could not be read or written.

The examples use the disk from the [web page](https://onenoted.github.io/blood-atoll/): choose "Save the image" there, or compute it with Blood:

```sh
blood build reef.main -o build/reef
build/reef reef.img
```

## Look

| Command | What it shows |
| --- | --- |
| `info IMAGE` | Size, layout, label, serial number, free space |
| `list IMAGE` | All files and folders; `--long` adds short names, all times and clusters |
| `stat IMAGE PATH` | Everything about one entry, with the place of its directory record |
| `get IMAGE PATH [OUT]` | The content of a file, or a part with `--from` and `--length` |
| `extents IMAGE PATH` | The pieces of a file and where they lie in the image |
| `compare IMAGE OTHER` | Every difference between two images; `--files` ignores labels, times and attributes |
| `fragments IMAGE` | How scattered files and free space are |
| `map IMAGE` | What every sector holds; `--first N --count N` for a part |
| `sector IMAGE N` | One sector: whose it is, and its bytes |
| `slice IMAGE FIRST COUNT OUT` | Raw sectors, saved to a file |
| `volumes IMAGE` | The partitions of a disk image, each checked |

```console
$ atoll extents reef.img '/Charts/Whole atoll.bmp' --from 23000 --length 2000
file_byte  image_byte  sector  clusters  bytes
    23000      125912     245         2    552
    23552      142848     279         3   1448
$ atoll map reef.img --first 32 --count 9
first  last  sectors  kind  file_byte  bytes  path
   32    32        1  root          -      -  -
   33    33        1  file          0    490  /README.TXT
   34    34        1  dir           0    512  /Charts
   35    35        1  dir           0    512  /Notes
   36    36        1  dir           0    512  /Soundings
   37    37        1  dir           0    512  /Tides
   38    38        1  dir           0    512  /Sounds
   39    39        1  file          0    116  /Notes/Supplies.txt
   40    40        1  file          0    512  /Soundings/March.csv
```

`slice`, `view --all` and `snapshot --all` copy unused space as well. It can hold parts of deleted files, so look at the result before you pass it on.

## Change

| Command | What it does |
| --- | --- |
| `put IMAGE PATH SOURCE [OUT]` | Adds a file; `--replace` replaces one |
| `mkdir IMAGE PATH [OUT]` | Adds a folder |
| `move IMAGE PATH TO [OUT]` | Renames or moves a file or folder, with everything in it |
| `remove IMAGE PATH [OUT]` | Removes a file or an empty folder and wipes its clusters |
| `set IMAGE PATH [OUT]` | `--attr=+RH-A` changes marks, `--at 2024-02-29T11:03:05` the times |
| `label IMAGE [OUT]` | `--label NAME`, `--clear` or `--id 0123ABCD` |

```console
$ echo 'Back in May.' > readme.txt
$ atoll put reef.img /README.TXT readme.txt --replace new.img
atoll: reef.img: /README.TXT is read-only
$ atoll set reef.img /README.TXT open.img --attr=-R
open.img: a copy with 32 bytes rewritten
$ atoll put open.img /README.TXT readme.txt --replace new.img
new.img: a copy with 7680 bytes rewritten
```

New files go into one free stretch if there is one that is long enough, and into several if not. They are dated 1 January 1980, so that the same steps always give the same bytes; `set --at` changes that. FAT stores the time of a change in steps of two seconds and only the day of the last access.

A changing command needs a sound volume. If `check` finds damage, [repair it first](recovery.md).

## Make

| Command | What it does |
| --- | --- |
| `format PROFILE [OUT]` | An empty volume |
| `repack IMAGE PROFILE [OUT]` | All files in a volume of another size, each in one piece |
| `import IMAGE OUT` | One volume out of a partitioned or padded image |
| `build MANIFEST [OUT]` | A volume from a list of files, see [manifests](manifests.md) |
| `verify MANIFEST IMAGE` | Compares every byte of an image with its manifest |
| `firmware MANIFEST [OUT]` | A C header that reads these files without a file system |

A profile is `floppy:360`, `floppy:720`, `floppy:1200`, `floppy:1440` or `floppy:2880`, or a size in MiB: `fat16:4` to `fat16:2047`, `fat32:34` to `fat32:4095`. The disks have no partition table and cannot start a computer. For FAT16 and FAT32 you can also choose:

| Option | Meaning |
| --- | --- |
| `--cluster BYTES` | A power of two from 512 to 32768. Without it, Atoll keeps the number of clusters moderate |
| `--align SECTORS` | Tables and data start at a multiple of this, up to 32, usually 8 |
| `--slots N` | Entries in the root folder, FAT16 only, usually 512. A multiple of 16 times the alignment |

```console
$ atoll format fat16:32 --cluster 2048 --align 16 --slots 1024
FAT16     33554432 bytes, 65536 sectors of 512, 16332 clusters of 2048, 1024 root slots

region    first   last  sectors     bytes
reserved      0     15       16      8192
fat1         16     79       64     32768
fat2         80    143       64     32768
root        144    207       64     32768
data        208  65535    65328  33447936
$ atoll repack reef.img fat32:64 card.img
...
$ atoll compare reef.img card.img
the same: 21 files, 5 folders, 606605 bytes
```

`repack` keeps names, order, times and marks, and leaves behind what belongs to the old medium: bad clusters, boot code and files pinned to a sector.

## Hand over

| Command | What it writes |
| --- | --- |
| `view IMAGE OUT` | The sector explorer with this disk in it, as one HTML file that works offline |
| `snapshot IMAGE [OUT]` | Everything about the volume as [JSON](snapshot.md) |

Both contain names, times and places, but no content. `--include PATH` adds a file, `--all` the whole image, up to 16 MiB of sectors that are not empty.

## Repair

`check`, `audit`, `repair`, `lost`, `rescue` and `reconnect` have [a page of their own](recovery.md).

## What it accepts

| | |
| --- | --- |
| Image | A FAT12, FAT16 or FAT32 volume alone, with padding behind it, or in one of the four primary partitions of an MBR |
| Sectors | 512, 1024, 2048 or 4096 bytes |
| Clusters | Up to 64 KiB |
| Allocation tables | One, or two that mirror each other |
| Entries | 65,536 files and folders, 65,536 slots in one folder |
| Paths | 32 folders deep, 1,024 bytes |
| Short names | Code page 850 |

Logical partitions, GPT, exFAT and real devices are not supported.
