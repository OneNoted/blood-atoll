import filecmp
import shutil
import struct
import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation
from wide import write_at


def replicas(work):
    clean = work / "clean.img"
    broken = work / "broken.img"
    fixed = work / "fixed.img"
    atoll("build", "examples/buoy/buoy.atoll", clean)
    data = clean.read_bytes()
    for i, sector in enumerate((1, 10)):
        modified = bytearray(data)
        modified[sector * 512 + 3] = 2
        modified[sector * 512 + 4] &= 0xF0
        broken.write_bytes(modified)
        report = atoll("audit", broken)
        assert "Rejected:" in report and "cycle at cluster 2" in report
        assert "Allocation consistent" in report and "1 differing logical entries" in report
        atoll("restore", broken, fixed, f"--fat={i + 1}", expected=2)
        assert not fixed.exists()
        atoll("restore", broken, fixed, f"--fat={2 - i}")
        assert fixed.read_bytes() == data and broken.read_bytes() == modified
        validation(fixed)
        fixed.unlink()
    changed = bytearray(data)
    changed[5120 + 4607] = 5
    broken.write_bytes(changed)
    report = atoll("audit", broken)
    assert report.count("Allocation consistent") == 2 and "0 differing logical entries" in report
    atoll("restore", broken, fixed, expected=2)
    assert not fixed.exists()
    print("Selected each intact FAT12 copy, rejected cycles and distinguished padding drift")


def records(work):
    clean = work / "card.img"
    broken = work / "broken.img"
    fixed = work / "fixed.img"
    atoll("format", "fat32:34", clean, "--label=ACTIVE")
    write_at(clean, 512 + 91, b"UNCHANGED")
    write_at(clean, 7 * 512 + 91, b"OTHER")
    for option, at, replacement in (
        ("--boot=3072", 510, b"\x00"),
        ("--boot=0", 3072 + 71, b"X"),
        ("--hints", 512 + 484, bytes(12)),
        ("--hints", 7 * 512 + 488, bytes(8)),
        ("--fat=2", 32 * 512 + 8, bytes(4)),
    ):
        shutil.copyfile(clean, broken)
        write_at(broken, at, replacement)
        if at == 510:
            assert "3072   sector size 512" in atoll("boots", broken)
            atoll("restore", broken, fixed, "--boot=0", expected=2)
            assert not fixed.exists()
        atoll("restore", broken, fixed, option)
        validation(fixed)
        assert filecmp.cmp(clean, fixed, shallow=False)
        assert not filecmp.cmp(broken, fixed, shallow=False)
        fixed.unlink()
    print("Repaired FAT32 boot records, free counters, signatures and root table byte-for-byte")


def link(stream, bits, base, index, value):
    address, shift = divmod(bits * index, 8)
    stream.seek(base + address)
    width = 4 if bits == 32 else 2
    word = int.from_bytes(stream.read(width), "little")
    mask = ((1 << min(bits, 28)) - 1) << shift
    stream.seek(base + address)
    stream.write(((word & ~mask) | (value << shift)).to_bytes(width, "little"))


def orphans(work, bits, profile, first):
    disk = work / "source.img"
    fixed = work / "repaired.img"
    raw = work / "raw"
    run("mkfs.fat", "-F", str(bits), "--invariant", "-C", disk, str(profile))
    run("mcopy", "-i", disk, "package.blood", "::/KEEP")
    with disk.open("rb") as stream:
        boot = stream.read(512)
    sector, spc, reserved, copies, slots = struct.unpack_from("<HBHBH", boot, 11)
    table = struct.unpack_from("<H", boot, 22)[0] or struct.unpack_from("<I", boot, 36)[0]
    data = (reserved + table * copies) * sector + slots * 32
    unit = sector * spc
    eoc = (1 << min(bits, 28)) - 1

    def links(pairs):
        with disk.open("r+b") as output:
            for i in range(copies):
                for cluster, successor in pairs:
                    link(output, bits, (reserved + table * i) * sector, cluster, successor)

    chain = [first, 91, 92, 48]
    links(list(zip(chain, chain[1:] + [eoc])) + [(65, eoc)])
    expected = b""
    for i, cluster in enumerate(chain):
        block = bytes([i + 1]) * unit
        expected += block
        write_at(disk, data + (cluster - 2) * unit, block)
    assert "5 unreachable clusters" in atoll("check", disk, expected=2)
    lost = {int(row["first_cluster"]): row for row in rows("lost", disk)}
    assert sorted(lost) == sorted([first, 65])
    assert lost[first]["runs"] == "3" and lost[first]["isolated"] == "yes"
    assert int(lost[first]["bytes"]) == len(expected)
    atoll("rescue", disk, "91", raw, expected=2)
    assert not raw.exists()
    atoll("rescue", disk, str(first), raw)
    assert raw.read_bytes() == expected
    atoll("reconnect", disk, "/Found blocks", fixed)
    validation(fixed)
    assert rows("lost", fixed) == []
    target = f"::/Found blocks/CL{first:06}.CHK"
    run("mcopy", "-i", fixed, target, work / "copy")
    assert (work / "copy").read_bytes() == expected
    assert "R" in run("mattrib", "-i", fixed, target).split("::")[0]
    run("mcopy", "-i", fixed, "::/KEEP", work / "kept")
    assert (work / "kept").read_bytes() == Path("package.blood").read_bytes()
    links([(86, 91), (88, 88)])
    atoll("reconnect", disk, "/More", work / "ambiguous.img", expected=2)
    atoll("rescue", disk, str(first), work / "ambiguous.bin", expected=2)
    assert not (work / "ambiguous.img").exists() and not (work / "ambiguous.bin").exists()
    print(f"FAT{bits} restored {len(expected)} raw bytes, kept live data and refused joins and loops")


if __name__ == "__main__":
    for exercise in (replicas, records):
        with tempfile.TemporaryDirectory() as path:
            exercise(Path(path))
    for options in ((12, 1440, 100), (16, 16384, 300), (32, 65536, 71000)):
        with tempfile.TemporaryDirectory() as path:
            orphans(Path(path), *options)
