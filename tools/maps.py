import re
import struct
import tempfile
from pathlib import Path

from interop import atoll, rows


def fat_value(table, bits, index):
    offset, shift = divmod(bits * index, 8)
    return (struct.unpack_from("<H", table, offset)[0] >> shift) & ((1 << bits) - 1)


def mark_bad(disk, bits, index):
    data = bytearray(disk.read_bytes())
    sector, _, reserved, copies = struct.unpack_from("<HBHB", data, 11)
    table = struct.unpack_from("<H", data, 22)[0]
    offset, shift = divmod(bits * index, 8)
    for i in range(copies):
        start = (reserved + i * table) * sector + offset
        old = struct.unpack_from("<H", data, start)[0]
        struct.pack_into("<H", data, start, old | (((1 << bits) - 9) << shift))
    disk.write_bytes(data)


def expected(disk, bits):
    raw = disk.read_bytes()
    bps, spc, reserved, copies, entries = struct.unpack_from("<HBHBH", raw, 11)
    length = struct.unpack_from("<H", raw, 22)[0]
    fat = raw[reserved * bps:(reserved + length) * bps]
    root = reserved + length * copies
    data = root + entries * 32 // bps
    count, leftover = divmod(len(raw) // bps - data, spc)
    layout = ["reserved"] * reserved
    for i in range(copies):
        layout += [f"fat{i + 1}"] * length
    layout += ["root"] * (data - root)
    slots = ["free"] * count
    for i in range(count):
        if fat_value(fat, bits, i + 2) == (1 << bits) - 9:
            slots[i] = "bad"
    for at in range(root * bps, data * bps, 32):
        if raw[at] == 0:
            break
        if raw[at] == 229 or raw[at + 11] & 8:
            continue
        name = "/" + raw[at:at + 8].decode().strip()
        id_ = struct.unpack_from("<H", raw, at + 26)[0]
        while 2 <= id_ < count + 2:
            assert slots[id_ - 2] == "free"
            slots[id_ - 2] = name
            id_ = fat_value(fat, bits, id_)
    for value in slots:
        layout.extend([value] * spc)
    return layout + ["tail"] * leftover


def verify(work, bits, profile):
    base = work / "base.img"
    src = work / "input"
    payload = bytes(range(256)) * 113 + b"END"
    src.write_bytes(payload)
    atoll("format", profile, base)
    mark_bad(base, bits, 7)
    atoll("mkdir", base, "/FILES", work / "dir.img")
    disk = work / "complete.img"
    predicted = rows("fit", work / "dir.img", str(len(payload)))
    atoll("put", work / "dir.img", "/DATA", src, disk)
    assert rows("extents", disk, "/DATA") == predicted
    planned = expected(disk, bits)
    covered = []
    raw = disk.read_bytes()
    for row in rows("map", disk):
        start = int(row["first_sector"])
        end = int(row["last_sector"]) + 1
        assert len(covered) == start and end - start == int(row["sectors"])
        kind = row["kind"]
        covered.extend([row["path"] if kind in {"file", "dir"} else kind] * (end - start))
        if kind == "file":
            size = int(row["bytes_used"])
            at = int(row["logical_offset"])
            assert raw[start * 512:start * 512 + size] == payload[at:at + size]
            assert "Owner /DATA" in atoll("sector", disk, str(end - 1))
    assert covered == planned
    bad = covered.index("bad")
    assert "Cluster 7" in atoll("sector", disk, str(bad))
    window = rows("map", disk, str(bad - 1), "3")
    assert sum(int(row["sectors"]) for row in window) == 3
    assert any(row["kind"] == "bad" for row in window)
    data = bytearray(raw)
    data[covered.index("fat2") * 512] ^= 1
    damaged = work / "damaged.img"
    damaged.write_bytes(data)
    atoll("map", damaged, expected=2)
    dump = atoll("hex", damaged, "0", "7", "40")
    octets = b"".join(bytes.fromhex(line[8:].split("|")[0]) for line in dump.splitlines())
    assert octets == data[7:47]
    copy = work / "copy.bin"
    atoll("slice", damaged, "1", "3", copy)
    assert copy.read_bytes() == data[512:2048]
    slack = re.search(r"File slack\s+(\d+)", atoll("fragment", disk))[1]
    assert int(slack) == covered.count("/DATA") * 512 - len(payload)
    print(f"FAT{bits} matched all {len(covered)} sectors and {slack} slack bytes")


if __name__ == "__main__":
    for bits, profile in [(12, "floppy:720"), (16, "fat16:4")]:
        with tempfile.TemporaryDirectory() as folder:
            verify(Path(folder), bits, profile)
