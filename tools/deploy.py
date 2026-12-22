import os
import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation


def compare(work):
    manifest = Path("examples/buoy/buoy.atoll")
    disk = work / "buoy.img"
    twin = work / "twin.img"
    atoll("build", manifest, disk)
    atoll("build", manifest, twin)
    expected = disk.read_bytes()
    assert expected == twin.read_bytes()
    validation(disk)
    frame = (manifest.parent / "frame.txt").read_bytes()
    assert expected[32768:33280] == frame.ljust(512, b"\x00")
    out = work / "frame.txt"
    run("mcopy", "-i", disk, "::/START.TXT", out)
    assert out.read_bytes() == frame
    atoll("verify", manifest, disk)
    for position in (39, 514, 10240, 32768, 33279, 65536, 1474559):
        corrupt = bytearray(expected)
        corrupt[position] ^= 1
        twin.write_bytes(corrupt)
        message = atoll("verify", manifest, twin, expected=2)
        assert f"byte {position}, sector {position // 512}," in message
        assert twin.read_bytes() == corrupt
    assert disk.read_bytes() == expected
    print("Rebuilt buoy and localized seven edits across metadata, payload, slack and free space")


def builds(work):
    manifest = work / "kit.atoll"
    payload = work / "static" / "data.bin"
    payload.parent.mkdir()
    content = bytes(range(256)) * 12000 + b"END"
    payload.write_bytes(content)
    disk = work / "kit.img"
    manifest.write_text(
        "volume\tfat16:4\t--id=fee10012\n"
        "bad\t4020\t30\n"
        "dir\t/log\n"
        "pin\t200\tstatic/empty-test.bin\t/Config table.dat\t+H\n"
        "file\tstatic/data.bin\t/log/DATA.BIN\n"
    )
    assert "empty-test.bin" in atoll("build", manifest, disk, expected=3)
    assert not disk.exists()
    pinned = payload.with_name("empty-test.bin")
    pinned.write_bytes(b"")
    assert "complete data clusters" in atoll("preview", manifest, expected=2)
    pinned.write_bytes(b"sample")
    atoll("build", manifest, disk)
    validation(disk)
    runs = rows("extents", disk, "/log/DATA.BIN")
    assert len(runs) == 3
    copy = work / "readback"
    run("mcopy", "-i", disk, "::/log/DATA.BIN", copy)
    assert copy.read_bytes() == content
    atoll("verify", manifest, disk)
    pinned.write_bytes(b"Sample")
    assert "sector 200" in atoll("verify", manifest, disk, expected=2)
    print("Exchanged a three-run FAT16 deployment with a pinned sector and a 30-cluster fault range")


def refuse(work):
    manifest = work / "reject.atoll"
    target = work / "no.img"
    (work / "data").write_bytes(b"item")
    (work / "link").symlink_to(work / "data")
    (work / "linked").symlink_to(work, target_is_directory=True)
    os.mkfifo(work / "pipe")
    for value in ("../data", "linked/data", "link", "pipe", "data/file", "/test"):
        manifest.write_text(f"volume\tfloppy:720\nfile\t{value}\t/test.dat\n")
        atoll("build", manifest, target, expected=2)
        assert not target.exists()
    manifest.write_bytes(b"volume\tfloppy:720\nfile\tdata\t/\xff")
    assert "UTF-8" in atoll("build", manifest, target, expected=2)
    assert not target.exists()
    print("Rejected nonregular files, escaping references and malformed UTF-8 before output")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        work = Path(root)
        compare(work)
        builds(work)
        refuse(work)
