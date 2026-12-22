import shutil
import struct
import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation
from wide import write_at


def mbr_entry(raw, slot, kind, start, size, active=False):
    struct.pack_into("<B3xB3xII", raw, 446 + (slot - 1) * 16, 128 if active else 0, kind, start, size)


def partitions(work):
    first = work / "buoy.img"
    second = work / "nested.img"
    disk = work / "disk.img"
    atoll("build", "examples/buoy/buoy.atoll", first)
    run("mkfs.fat", "--invariant", "-F", "32", "-C", second, "65536")
    run("mmd", "-i", second, "::/A", "::/A/B")
    run("mcopy", "-i", second, "README.md", "::/A/B/Notes.txt")
    header = bytearray(512)
    header[510:] = b"\x55\xaa"
    mbr_entry(header, 1, 1, 63, 2880, True)
    mbr_entry(header, 2, 131, 3000, 100)
    mbr_entry(header, 4, 12, 4096, 131080)
    with disk.open("wb") as stream:
        stream.write(header)
        stream.seek(63 * 512)
        stream.write(first.read_bytes())
        stream.seek(4096 * 512)
        with second.open("rb") as source:
            shutil.copyfileobj(source, stream)
        stream.write(b"\xff" * 4096)
    table = rows("volumes", disk, "--check")
    assert [r["slot"] for r in table] == ["1", "2", "4"]
    assert table[0]["active"] == "yes" and table[0]["files"] == "3"
    assert table[1]["status"] == "unsupported"
    assert table[2]["directories"] == "2" and table[2]["padding"] == "4096"
    for slot in ("0", "2", "3"):
        atoll("import", disk, slot, work / "refused", expected=2)
    assert not (work / "refused").exists()
    target = work / "volume.img"
    atoll("import", disk, "4", target)
    validation(target)
    atoll("compare", second, target)
    with disk.open("rb") as src, target.open("rb") as dst:
        src.seek(4096 * 512)
        while data := dst.read(65536):
            assert src.read(len(data)) == data
        assert src.read() == b"\xff" * 4096
    run("mcopy", "-i", target, "::/A/B/Notes.txt", work / "notes")
    assert (work / "notes").read_bytes() == Path("README.md").read_bytes()
    write_at(disk, 4096 * 512 + 6 * 512 + 71, b"Z")
    damaged = rows("volumes", disk, "--check")
    assert damaged[0]["status"] == "ready" and "backup boot" in damaged[2]["status"]
    atoll("import", disk, "4", work / "refused", expected=2)
    assert not (work / "refused").exists()
    atoll("import", disk, "1", work / "valid.img")
    assert (work / "valid.img").read_bytes() == first.read_bytes()
    print("Selected independent FAT12 and FAT32 primary partitions with nonzero offsets and padding")


def padded(work):
    disk = work / "large.img"
    run("mkfs.fat", "-S", "1024", "-s", "1", "-F", "32", "-C", disk, "70000")
    run("mcopy", "-i", disk, "package.blood", "::/REFERENCE")
    with disk.open("ab") as stream:
        stream.write(b"extra")
    report = rows("volumes", disk, "--check")[0]
    assert report["slot"] == "0" and report["files"] == "1"
    assert int(report["padding"]) >= 5
    assert "sector count" in atoll("check", disk, expected=2)
    target = work / "trimmed.img"
    atoll("import", disk, "0", target)
    assert target.stat().st_size == int(report["volume_bytes"])
    validation(target)
    atoll("get", target, "/REFERENCE", work / "ref")
    assert (work / "ref").read_bytes() == Path("package.blood").read_bytes()
    print("Trimmed a padded mkfs.fat volume with 1024-byte sectors and preserved the live file")


if __name__ == "__main__":
    for exercise in (partitions, padded):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
