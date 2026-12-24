# Find and repair damage

Work on a copy of the medium and keep the original. Atoll never writes to the image it reads, but only you can tell whether the repaired files hold what they should.

## What is wrong

`check` names every problem it finds and ends with status 1 if one of them matters.

```console
$ atoll check bad.img
damage: the two allocation tables differ in 1 byte, the first at table byte 3
damage: a table entry points nowhere: 3840 at cluster 2
damage: /station is cut off after cluster 2, where the table holds no cluster of this volume
3 problems in 3 files, 2 folders, 369 bytes
```

Lines that start with `note` are harmless: a free count that another system did not update, or a card that was pulled out without unmounting while everything on it is still in order. Such a volume can be changed like a sound one. `list`, `get` and `view` work on a damaged volume, too, as far as a file can be followed. That may be enough to save what you need.

You can make this image yourself. It is the [buoy example](manifests.md) with one byte of the first table set to zero:

```sh
atoll build examples/buoy/buoy.atoll buoy.img
cp buoy.img bad.img
printf '\0' | dd of=bad.img bs=1 seek=515 conv=notrunc
```

## The two tables disagree

`audit` reads the volume once with each copy of the allocation table and lists the clusters where they differ.

```console
$ atoll audit bad.img
boot sector at byte 0: FAT12, 1474560 bytes

with allocation table 1
damage: the two allocation tables differ in 1 byte, the first at table byte 3
damage: a table entry points nowhere: 3840 at cluster 2
damage: /station is cut off after cluster 2, where the table holds no cluster of this volume
3 problems in 3 files, 2 folders, 369 bytes

with allocation table 2
damage: the two allocation tables differ in 1 byte, the first at table byte 3
1 problem in 3 files, 2 folders, 369 bytes

cluster  table_1         table_2
      2  3840 (illegal)  end
```

Here the second table makes sense and the first does not, so the second one is the one to trust:

```console
$ atoll repair bad.img fixed.img --table 2
fixed.img: a copy with 9216 bytes rewritten
$ atoll check fixed.img
sound: 3 files, 2 folders, 369 bytes
```

`repair` refuses if the trusted table leads to damage itself. If both tables make sense, Atoll cannot know which one is newer. Repair into two files and compare them.

## The boot sector is gone

A card whose first sector is lost looks empty, and most systems offer to format it. Only FAT32 keeps a second boot sector, usually in sector 6. If the first one cannot be read, every command says where the spare one is:

```console
$ atoll list card.img
atoll: card.img: the boot sector cannot be used: no boot sector signature; there is a spare one, try atoll repair --boot 3072
$ atoll repair card.img saved.img --boot 3072
saved.img: a copy with 512 bytes rewritten
```

The [web page](https://onenoted.github.io/blood-atoll/) puts the spare one in place by itself when you open such an image. `audit` lists all boot sectors it finds.

`--boot 0` does the reverse and renews the spare from the first one. `--counts` counts the free clusters again and rewrites the FSInfo sector that holds the number.

## The image is cut short

If copying the medium stopped early, Atoll says how many bytes are missing and does not open the image:

```console
$ atoll info short.img
atoll: short.img: not a FAT volume: the volume has 1474560 bytes, but only 1000000 are here
```

Fill a copy up with zeros, with the number from the message. The folders and all files that lie in the part you have can then be read:

```sh
cp short.img whole.img
truncate -s 1474560 whole.img
```

`check` cannot see what is missing inside a file, so use `atoll extents` to find out whether a file reaches past the end of `short.img`.

## Clusters that belong to no file

If a directory record is lost, the clusters of the file are still marked as used. `lost` follows such chains.

```console
$ atoll lost lost.img
cluster  sector  clusters  runs  bytes  start  end
      2      33         1     1    512  whole  closed
      3      34         1     1    512  whole  closed
      4      35         1     1    512  whole  closed
$ atoll rescue lost.img 2 cluster2.bin
cluster2.bin: 512 bytes
$ atoll reconnect lost.img /Found rejoined.img
rejoined.img: a copy with 16896 bytes rewritten
```

`rescue` saves one chain to a file. `reconnect` puts all of them into a new folder, as read-only files named after their first cluster, such as `CL000002.CHK`. It does so only if every chain is whole. The real names and lengths are gone, so the end of each file can hold bytes that never belonged to it.

To get this image, set byte 9760 of `buoy.img` to 229, the mark of a deleted entry.
