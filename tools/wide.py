import struct
import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation


def write_at(disk, offset, data):
    with disk.open("r+b") as output:
        output.seek(offset)
        output.write(data)


def imported(work):
    disk = work / "high.img"
    run("mkfs.fat", "-F", "32", "--invariant", "-C", disk, "65536")
    write_at(disk, 512 + 492, struct.pack("<I", 70000))
    run("mmd", "-i", disk, "::/CABIN")
    target = "/CABIN/Signal map.txt"
    run("mcopy", "-i", disk, "README.md", "::" + target)
    names = []
    for i in range(20):
        item = work / f"L{i:02}.DAT"
        item.write_bytes(b"")
        names.append(item)
    run("mcopy", "-i", disk, *names, "::/")
    validation(disk)
    table = {row["path"]: row for row in rows("tree", disk)}
    assert int(table[target]["start"]) > 65535
    assert int(table["/CABIN"]["start"]) > 65535
    out = work / "check"
    atoll("get", disk, target, out)
    assert out.read_bytes() == Path("README.md").read_bytes()
    roots = [r for r in rows("map", disk) if r["kind"] == "root"]
    assert len(roots) == 2 and int(roots[1]["logical_offset"]) == 512
    assert "21 files, 1 directories" in atoll("check", disk)
    print("Decoded real high-word cluster IDs and a two-run root directory")


def created(work):
    disk = work / "atoll.img"
    atoll("format", "fat32:34", disk, "--label=CRANE", "--id=7700BEEF")
    assert "7700-BEEF" in run("mdir", "-i", disk, "::/")
    assert "Warning" not in atoll("headers", disk)
    run("mcopy", "-i", disk, "package.blood", "::/MANIFEST")
    validation(disk)
    assert "Allocation consistent" in atoll("check", disk)
    with disk.open("rb") as source:
        boot = source.read(512)
        hints = source.read(512)
    count = struct.unpack_from("<I", hints, 488)[0]
    write_at(disk, 512 + 488, struct.pack("<I", count + 1))
    assert "Warning" in atoll("check", disk)
    write_at(disk, 512, b"\x00")
    assert "signature" in atoll("check", disk, expected=2)
    assert "signature" in atoll("headers", disk)
    write_at(disk, 512, hints)
    write_at(disk, 6 * 512 + 71, b"Y")
    assert "first at 71" in atoll("headers", disk)
    assert "backup boot" in atoll("check", disk, expected=2)
    write_at(disk, 6 * 512, boot)
    write_at(disk, 32 * 512 + 4, b"\x00")
    assert "disagree" in atoll("check", disk, expected=2)
    print("Validated blank FAT32 media and distinguished damaged mirrors, signatures and stale hints")


if __name__ == "__main__":
    for exercise in (imported, created):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
