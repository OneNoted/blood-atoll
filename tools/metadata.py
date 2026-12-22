import os
import re
import struct
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from interop import atoll, rows, run, validation


def files(disk):
    return {entry["path"]: entry for entry in rows("inventory", disk)}


def clocks(work):
    base = work / "base.img"
    named = work / "named.img"
    locked = work / "locked.img"
    path = "/Field records.txt"
    atoll("format", "floppy:1440", base)
    atoll("put", base, path, "README.md", named)
    atoll("set", named, path, locked, "--attr=+hsr-a", "--at=2000-02-29T11:03:05.67")
    old, new = named.read_bytes(), locked.read_bytes()
    offset = int(re.search(r"byte (\d+), sector", atoll("stat", locked, path))[1])
    changes = {i - offset for i, (a, b) in enumerate(zip(old, new, strict=True)) if a != b}
    assert changes == {11, 13, 14, 15, 16, 17, 18, 19, 22, 23, 24, 25}
    date = (20 << 9) | (2 << 5) | 29
    clock = (11 << 11) | (3 << 5) | 2
    assert struct.unpack_from("<BHHHxxHH", new, offset + 13) == (167, clock, date, date, clock, date)
    flags = run("mattrib", "-i", locked, "::" + path).split()[0]
    assert set(flags) == set("RHS")
    assert files(locked)[path]["created"] == "2000-02-29T11:03:05.67"
    assert files(locked)[path]["attributes"] == "RHS---"
    atoll("remove", locked, path, work / "denied.img", expected=2)
    assert not (work / "denied.img").exists()
    recovered = work / "recovered"
    run("mcopy", "-m", "-i", locked, "::" + path, recovered)
    assert recovered.stat().st_mtime == datetime(2000, 2, 29, 11, 3, 4, tzinfo=timezone.utc).timestamp()
    assert recovered.read_bytes() == Path("README.md").read_bytes()
    run("mattrib", "-r", "-h", "-s", "+a", "-i", locked, "::" + path)
    assert files(locked)[path]["attributes"] == "-----A"
    validation(locked)
    print("Verified raw FAT clocks, mtools file times, two-way attributes and protected edits")


def labels(work):
    disk = work / "root.img"
    atoll("format", "fat16:4", disk)
    for index, value in enumerate(["BLUE", "PURPLE", ""]):
        target = work / f"step-{index}.img"
        option = "--label=" + value if value else "--clear"
        atoll("volume", disk, target, option, "--id=0123ABCD")
        report = run("mdir", "-i", target, "::")
        assert "0123-ABCD" in report
        assert (f"is {value}" if value else "has no label") in report
        assert "Warning" not in atoll("check", target)
        validation(target)
        disk = target
    print("Verified label creation, synchronized updates and clearing in FAT16")


if __name__ == "__main__":
    os.environ["TZ"] = "UTC"
    with tempfile.TemporaryDirectory() as folder:
        clocks(Path(folder))
        labels(Path(folder))
