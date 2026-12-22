# Snapshot schema atoll/1

`snapshot IMAGE OUT` writes one UTF-8 JSON object. The index is limited to 8 MiB before optional data. All numbers are nonnegative integers. Offset and sector fields start at zero. Times use the original local FAT clock. A dash means no timestamp and `invalid` means a clock field failed validation.

## Volume

| Key | Meaning |
| --- | --- |
| schema | Literal string `atoll/1` |
| label, serial, oem | Root directory label, decimal volume ID or zero, printable boot OEM field |
| bits, sectorBytes, sectors | FAT entry width and logical sector geometry |
| sectorsPerCluster, clusters, dataStart | Allocation geometry and first data sector |
| rootCluster, rootSlots, rootStart | FAT32 first root cluster or zero, fixed slot count or zero, first physical sector |
| backup, fsinfo | FAT32 reserved metadata sectors, zero if absent |
| reserved, copies, tableSectors | Reserved sector count, number of FAT copies and sectors per table |
| free, used, bad | Cluster counts, including the FAT32 root in used space |
| files, directories, payload | Live counts excluding root and total file bytes |
| fragmented | Number of allocated chains with multiple runs, including the root |

## Entries

`entries` is an array in breadth-first order. The root is implicit. Each record has a one-based `id`, a `parent` ID or zero for root, `kind` equal to `file` or `dir`, an absolute `path`, and the local short `alias`. `flags` contains six positions for read-only, hidden, system, volume, directory and archive bits. A dash means clear.

`size` is zero for directories. `first`, `clusters` and `runs` describe allocation. `record` is the physical image byte offset of the short entry. `slot` is its logical slot number within its parent. The `longSlots` immediately preceding slots form the VFAT name and can cross physical extents. `created`, `modified` and `accessed` give local creation time to hundredths, modification time to two seconds and access date.

## Spans and optional data

`spans` partitions the entire image in ascending physical order. Each span covers `count` sectors from `start`. The `kind` is one of reserved, fat1, fat2, root, dir, file, free, bad or tail. File and directory spans link to an entry through `owner`. Other spans use zero. For allocated chains including FAT32 root, `logical` is the first logical byte offset and `bytes` is the populated length, excluding final file slack. Other spans set both to zero.

Only one optional property may be present.

* `payloads` maps decimal entry IDs to hexadecimal file contents. Absent IDs have no embedded data. Empty strings represent selected empty files.
* `image` maps decimal sector numbers to hexadecimal sectors. A missing number is a complete zero sector. Any bytes in unallocated space and slack are included.
