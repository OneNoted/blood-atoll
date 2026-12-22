import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation


def check_profile(work, profile, size, *flags):
    disk = work / "fresh.img"
    plan = atoll("plan", profile, *flags)
    text = atoll("format", profile, disk, *flags, "--id=1FA0B307", "--label=Atoll lab")
    assert disk.stat().st_size == size
    assert text == atoll("info", disk)
    assert "1FA0-B307" in text
    assert plan.endswith(atoll("regions", disk))
    offset = 0
    with disk.open("rb") as stream:
        for record in rows("regions", disk):
            assert int(record["first_sector"]) * 512 == offset
            end = (int(record["last_sector"]) + 1) * 512
            assert end - offset == int(record["bytes"]) == int(record["sectors"]) * 512
            if record["region"] in {"data", "tail"}:
                stream.seek(offset)
                remaining = end - offset
                while remaining:
                    chunk = min(65536, remaining)
                    assert stream.read(chunk) == bytes(chunk)
                    remaining -= chunk
            offset = end
    assert offset == size
    atoll("format", profile, disk, expected=3)
    validation(disk)
    listing = run("mdir", "-i", disk, "::")
    assert "ATOLL LAB" in listing and "1FA0-B307" in listing
    run("mcopy", "-i", disk, "README.md", "::/MANUAL.TXT")
    run("mmd", "-i", disk, "::/LOGS")
    validation(disk)
    assert "1 files, 1 directories" in atoll("check", disk)
    atoll("get", disk, "/manual.txt", work / "copy")
    assert (work / "copy").read_bytes() == Path("README.md").read_bytes()
    print(profile, "passed read and write checks with", size, "bytes")


def deterministic(work):
    a = work / "a.img"
    b = work / "b.img"
    atoll("format", "floppy:1440", a)
    atoll("format", "floppy:1440", b)
    assert a.read_bytes() == b.read_bytes()
    validation(a)
    for arg in ("--slots=4", "--cluster=64", "--label=INVALID.NAME", "--id=xx"):
        target = work / "bad.img"
        atoll("format", "fat16:8", target, arg, expected=2)
        assert not target.exists()
    print("Default images match byte-for-byte, invalid jobs create no output")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        deterministic(Path(folder))
    for size in (360, 720, 1200, 1440, 2880):
        with tempfile.TemporaryDirectory() as folder:
            check_profile(Path(folder), f"floppy:{size}", size * 1024)
    for size, flags in [(4, []), (32, ["--align=16", "--slots=1024"]), (64, ["--cluster=4096", "--align=1"])]:
        with tempfile.TemporaryDirectory() as folder:
            check_profile(Path(folder), f"fat16:{size}", size * 1048576, *flags)
