# Atoll

Open, edit, check and repair FAT disk images: floppies, SD cards and USB sticks saved as a file, in the browser or on the command line.

[Try it live](https://onenoted.github.io/blood-atoll/) | [Docs](docs/commands.md) | [Releases](https://github.com/OneNoted/blood-atoll/releases) | [![CI](https://github.com/OneNoted/blood-atoll/actions/workflows/ci.yml/badge.svg)](https://github.com/OneNoted/blood-atoll/actions/workflows/ci.yml)

[![The web page with a floppy open: a round map of its clusters, one file in seven pieces marked in coral, the folders and a preview of that file beside it](docs/atoll.webp)](https://onenoted.github.io/blood-atoll/)

## What you can do with it

- **Get files off an old disk.** Drop the image on [the page](https://onenoted.github.io/blood-atoll/) and walk through its folders. Pictures, sounds and text open right there, and nothing is uploaded. In a script: `atoll get disk.img /DOCS/LETTER.TXT letter.txt`.
- **Fill a disk for an emulator or a board.** Make an empty floppy, FAT16 or FAT32 image, add files, save it. [A manifest](docs/manifests.md) builds the same image every time, can pin a file to a sector and writes a C header that finds it.
- **See where a file sits.** The map shows its clusters and the jumps between them. `atoll extents` prints them, and the [sector explorer](https://onenoted.github.io/blood-atoll/explore/) goes down to single bytes.
- **Find damage and undo it.** `atoll check` names every problem, `atoll repair` writes the good copy of the allocation table over the bad one, `atoll reconnect` collects lost clusters. A FAT32 card that has lost its first sector, the one your computer offers to format, opens with the spare copy of it. [How to go about it](docs/recovery.md).
- **Move everything to another size.** `atoll repack old.img fat32:64 card.img` keeps names, dates and order, and `atoll compare` proves it.

The image you open is never written to. Every change goes into a new file.

## Install

Open [the page](https://onenoted.github.io/blood-atoll/), there is nothing to install.

For the command line, download `atoll-linux-x86_64.tar.gz`, `atoll-linux-arm64.tar.gz` or `atoll-macos-arm64.tar.gz` from the [latest release](https://github.com/OneNoted/blood-atoll/releases/latest) and unpack it:

```sh
tar -xzf atoll-linux-x86_64.tar.gz
atoll/atoll --help
```

Or build it with [Blood](https://blood-lang.org) and Clang:

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh && sh install.sh
export PATH="$HOME/.blood/bin:$PATH"
git clone https://github.com/OneNoted/blood-atoll
cd blood-atoll
blood pkg update
mkdir -p build
blood build -o build/atoll
```

## A first session

The page shows the disk of a made-up reef survey. "Save the image" there gives you `reef.img`, or a small Blood program computes it:

```console
$ blood build reef.main -o build/reef
ok: built reef.main -> build/reef
$ build/reef reef.img
$ build/atoll extents reef.img '/Charts/Whole atoll.bmp'
file_byte  image_byte  sector  clusters  bytes
        0      102912     201        46  23552
    23552      142848     279        31  15872
    39424      176128     344        58  29696
    69120      222720     435        24  12288
    81408      252416     493        40  20480
   101888      289792     566        35  17920
   119808      325120     635        20   9882
$ build/atoll repack reef.img floppy:720 small.img
...
free      107520 bytes in 105 clusters
$ build/atoll compare reef.img small.img
the same: 21 files, 5 folders, 606605 bytes
```

Now break one byte in the first of its two allocation tables:

```console
$ cp reef.img bad.img
$ printf '\0' | dd of=bad.img bs=1 seek=900 conv=notrunc status=none
$ build/atoll check bad.img
damage: the two allocation tables differ in 1 byte, the first at table byte 388
damage: /Charts/Whole atoll.bmp shares cluster 3 with an earlier entry
damage: 197 clusters in use without belonging to anything, from 259 on
3 problems in 21 files, 5 folders, 606605 bytes
$ build/atoll repair bad.img fixed.img --table 2
fixed.img: a copy with 9216 bytes rewritten
$ build/atoll compare reef.img fixed.img
the same: 21 files, 5 folders, 606605 bytes
```

## How it works

The library takes the bytes of an image and returns values. Opening a volume reads its table and folders once and collects every fault it meets as a typed value, so a damaged disk opens like any other. An edit returns a `Draft`, a list of places and the bytes to write there. The command line writes it into a copy of the file, the page into its copy in memory.

If you want to read Blood, this split is the interesting part. A function that touches files has to say so with `needs { std.sys.Fs }`, and the compiler checks it. No function in `atoll/` has such a line, so the same code runs natively, in tests and as WebAssembly. Numbers that are easy to confuse have types: a `Cluster` is not a sector, and a table entry is a `Link` that is free, bad, the end, illegal or the next cluster.

| Folder | What is in it |
| --- | --- |
| [atoll/](atoll) | The library: `volume` reads, `edit` changes, `build` makes, `recover` repairs |
| [cli/](cli) | The command line |
| [wasm/](wasm) | The library for the browser |
| [viewer/](viewer) | The sector explorer and the JavaScript binding |
| [site/](site) | The web page, built by `mise run site` |
| [examples/](examples) | The reef disk as a Blood program, and the disk of a buoy with a C reader |

`blood test` runs the tests. Four of them are properties: random edits compared with a simple model, damaged images, edits on images with harmless faults, and partition tables. `mise run oracle` lets fsck.fat, mkfs.fat, mtools and a C compiler judge the results, and `mise run page` uses the web page in headless Chromium.

## Limits

- FAT12, FAT16 and FAT32 only, alone or in a primary MBR partition. No exFAT, no GPT, no logical partitions.
- Atoll works on image files. It neither reads a drive directly nor mounts anything.
- An edit writes a complete copy of the image. The browser keeps the whole image in memory; 600 MB open in under a second on a desktop, for much more take the command line.
- On the command line, new files are dated 1 January 1980, so that the same steps give the same bytes. `atoll set --at` changes that.
- Short names use code page 850.
- Blood is pre-alpha, and a new compiler can break the build. Keep your originals.

## More

- [Commands](docs/commands.md), [damage and repair](docs/recovery.md), [manifests and firmware](docs/manifests.md), [the library](docs/library.md), [snapshot JSON](docs/snapshot.md)
- [Quarry](https://github.com/OneNoted/blood-quarry) runs SQL on the CSV files you find on such a disk.
- [Strata](https://github.com/OneNoted/blood-strata) keeps sensor readings on bare flash chips, without a file system, and survives a pulled plug.
- [All programs in this collection](https://github.com/OneNoted/blood-transfusions-boogaloo)
