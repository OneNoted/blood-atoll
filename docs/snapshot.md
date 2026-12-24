# Snapshot JSON

`atoll snapshot IMAGE [OUT]` writes one JSON object with everything about a volume. The page of `atoll view` contains the same object. The schema is called `atoll/2`.

All numbers are nonnegative integers. Offsets and sectors start at zero. Times are in the local time of whatever wrote them, since FAT knows no time zones. A dash means that there is no time, `invalid` that the field holds none that exists.

## Volume

| Key | Meaning |
| --- | --- |
| schema | Literal string `atoll/2` |
| label, serial, oem | Root directory label, decimal volume ID or zero, printable boot OEM field |
| bits, sectorBytes, sectors | FAT entry width and logical sector geometry |
| sectorsPerCluster, clusters, dataStart | Allocation geometry and first data sector |
| rootCluster, rootSlots, rootStart | FAT32 first root cluster or zero, fixed slot count or zero, first physical sector |
| backup, fsinfo | FAT32 reserved metadata sectors, zero if absent |
| reserved, copies, tableSectors | Reserved sector count, number of FAT copies and sectors per table |
| free, used, bad | Cluster counts, including the FAT32 root in used space |
| files, directories, payload | Live counts excluding root and total file bytes |
| fragmented | Number of allocated chains with multiple runs, including the root |
| problems | What `check` finds, each with `text` and `harmless` |

## Entries

`entries` is an array in breadth-first order. The root is implicit. Each record has a one-based `id`, a `parent` ID or zero for root, `kind` equal to `file` or `dir`, an absolute `path`, and the local short `alias`. `flags` contains six positions for read-only, hidden, system, volume, directory and archive bits. A dash means clear.

`size` is zero for directories. `first`, `clusters` and `runs` describe allocation. `record` is the physical image byte offset of the short entry. `slot` is its logical slot number within its parent. The `longSlots` immediately preceding slots form the VFAT name and can cross physical extents. `created`, `modified` and `accessed` give local creation time to hundredths, modification time to two seconds and access date.

## Spans and optional data

`spans` partitions the entire image in ascending physical order. Each span covers `count` sectors from `start`. The `kind` is one of reserved, fat1, fat2, root, dir, file, free, bad, lost or tail. Lost clusters are in use but belong to no file. File and directory spans link to an entry through `owner`. Other spans use zero. For allocated chains including FAT32 root, `logical` is the first logical byte offset and `bytes` is the populated length, excluding final file slack. Other spans set both to zero.

Content is optional.

* With `--include PATH`, an entry has `content`, its bytes in Base64. Other entries lack it.
* With `--all`, `image` is an array of runs of sectors that are not empty. Each has the sector `start` and its `data` in Base64. Missing sectors are zero. Bytes in unallocated space and slack are included.
