# Manifests and firmware

A manifest is a text file that lists what goes onto a disk. The same manifest and the same files always give the same image, byte for byte.

[`examples/buoy/buoy.atoll`](../examples/buoy/buoy.atoll) describes the disk of a buoy that logs its measurements. It has settings in a folder, a start record at a fixed sector and two clusters that are marked bad:

```console
$ atoll build examples/buoy/buoy.atoll buoy.img
FAT12     1474560 bytes, 2880 sectors of 512, 2847 clusters of 512, 224 root slots

region    first  last  sectors    bytes
reserved      0     0        1      512
fat1          1     9        9     4608
fat2         10    18        9     4608
root         19    32       14     7168
data         33  2879     2847  1457664

line  kind  sector  clusters  runs  bytes  path
   3  dir       33         1     1      0  /station
   4  file      34         1     1     95  /station/Channel settings.ini
   5  file      35         1     1    139  /station/Calibration table.csv
   6  pin       64         1     1    135  /START.TXT
   8  dir       36         1     1      0  /log
$ atoll verify examples/buoy/buoy.atoll buoy.img
buoy.img matches in all 1474560 bytes
```

Without `buoy.img` at the end, `build` only shows the plan.

## The format

Each line is one instruction. Its fields are separated by exactly one tab, so names may contain spaces. The first line describes the volume, the others come in any number:

| Line | Fields |
| --- | --- |
| `volume` | A profile such as `floppy:1440` or `fat16:32`, then options: `--label=NAME`, `--id=0007A004`, `--cluster=2048`, `--align=16`, `--slots=1024` |
| `time` | A time such as `2024-06-30T06:02:09.10` for all lines below it |
| `dir` | The path in the image |
| `file` | A source file, the path in the image |
| `pin` | A sector, a source file, the path in the image |
| `bad` | The first cluster and how many to mark as bad |

`dir`, `file` and `pin` take one more field with marks, such as `+RS-A`. A folder has to be declared before what goes into it. Sources are looked up below the folder of the manifest; links and `..` are refused.

Pinned files and bad clusters get their place first, everything else follows in the order of the lines. A pinned file always lies in one piece and has to start at the first sector of a cluster.

## Read the files from firmware

A small device can read such a disk without knowing FAT. `firmware` writes a C99 header with the place of every file:

```console
$ atoll firmware examples/buoy/buoy.atoll station.h
station.h: 3133 bytes
$ cc -std=c99 -I. examples/buoy/reader.c -o buoy-reader
$ ./buoy-reader <buoy.img
BUOY/1
station=07
sector_bytes=512
configuration=/station/Channel settings.ini
calibration=/station/Calibration table.csv
samples=/log
```

You supply a function that reads one sector into a buffer and returns 0. The header has three functions:

| Function | What it does |
| --- | --- |
| `atoll_find(path)` | The number of a file, or `ATOLL_FILE_COUNT` if there is none. The path has to match exactly |
| `atoll_read(reader, file, offset, dest, length)` | Copies bytes. Returns `ATOLL_OK`, `ATOLL_IO` or `ATOLL_INVALID` |
| `atoll_map(file, offset, &address)` | How many bytes follow in one piece, and where they start in the image. Useful for DMA |

[`examples/buoy/reader.c`](../examples/buoy/reader.c) shows all of it in one page. The header describes the image as it was built. If something else writes to the disk, the header no longer fits, so run `atoll verify` before you ship both.
