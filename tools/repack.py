import tempfile
from pathlib import Path

from interop import atoll, imported, rows, run, validation


SENTINEL = b"SOURCE-SLACK-MUST-STAY-BEHIND"


def assert_absent(path):
    with path.open("rb") as stream:
        tail = b""
        while data := stream.read(65536):
            assert SENTINEL not in tail + data
            tail = data[-len(SENTINEL):]


def seed(disk, target):
    regions = rows("map", disk)
    last = rows("extents", disk, target)[-1]
    stale = int(last["image_offset"]) + int(last["bytes"])
    free = next(r for r in regions if r["kind"] == "free")
    root = next(r for r in regions if r["kind"] == "root")
    slot = (int(root["last_sector"]) + 1) * 512 - 32
    assert (stale + len(SENTINEL)) // 512 == stale // 512
    with disk.open("r+b") as output:
        for at in (stale, int(free["first_sector"]) * 512, slot):
            output.seek(at)
            output.write((b"\xe5" if at == slot else b"") + SENTINEL)
    validation(disk)


def payload_mismatch(work, disk, target):
    broken = work / "changed.img"
    atoll("repack", disk, "floppy:720", broken)
    extent = rows("extents", broken, target)[0]
    with broken.open("r+b") as output:
        at = int(extent["image_offset"]) + 65537
        output.seek(at)
        value = output.read(1)[0]
        output.seek(at)
        output.write(bytes([value ^ 1]))
    for flags in ([], ["--files"]):
        message = atoll("compare", disk, broken, *flags, expected=2)
        assert "payload differs at file byte 65537" in message, message
    print("Both comparison modes caught a late payload mismatch inside a split source extent")


def migrations(work):
    first = imported(work, "archive", 1440)
    target = "/ROT/TEST/DATA.BIN"
    seed(first, target)
    expected = work / "source.bin"
    run("mcopy", "-i", first, "::" + target, expected)
    original = first.read_bytes()
    source = first
    profiles = [
        ("fat32:34",),
        ("fat16:16", "--cluster=2048", "--align=16"),
        ("floppy:360",),
    ]
    for index, (profile, *options) in enumerate(profiles):
        packed = work / f"step{index}.img"
        preview = atoll("estimate", source, profile, *options)
        report = atoll("repack", source, profile, packed, *options)
        assert report.startswith(preview)
        validation(packed)
        assert "0 fragmented chains" in atoll("check", packed)
        assert "and metadata" in atoll("compare", first, packed)
        assert_absent(packed)
        recovered = work / f"copy{index}"
        run("mcopy", "-i", packed, "::" + target, recovered)
        assert recovered.read_bytes() == expected.read_bytes()
        source = packed
    assert first.read_bytes() == original
    repeated = work / "again.img"
    atoll("repack", source, "floppy:360", repeated)
    assert source.read_bytes() == repeated.read_bytes()
    print("Preserved fragmented payload and metadata across all widths, discarded slack and verified idempotence")
    payload_mismatch(work, first, target)
    tagged = work / "tagged.img"
    atoll("set", source, target, tagged, "--attr=+R")
    assert "attribute" in atoll("compare", source, tagged, expected=2)
    atoll("compare", source, tagged, "--files")
    atoll("repack", first, "fat16:16", tagged, expected=3)


def reject(work):
    manifest = work / "full.atoll"
    data = work / "record"
    data.write_bytes(b"sample")
    manifest.write_text(
        "volume\tfloppy:1440\n" + "".join(f"file\trecord\t/N{i}\n" for i in range(120))
    )
    disk = work / "disk.img"
    atoll("build", manifest, disk)
    impossible = work / "no.img"
    assert "120 root slots" in atoll("repack", disk, "floppy:360", impossible, expected=2)
    data.write_bytes(bytes(750000))
    empty = work / "empty.img"
    atoll("format", "floppy:1440", empty)
    atoll("put", empty, "/BIG", data, work / "large.img")
    full = atoll("repack", work / "large.img", "floppy:720", impossible, expected=2)
    assert "/BIG:" in full
    assert not impossible.exists()
    print("Rejected undersized fixed root and data area before creating a target")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as root:
        work = Path(root)
        migrations(work)
        reject(work)
