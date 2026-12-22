import json
import random
import struct
import tempfile
from pathlib import Path

from interop import atoll, rows


def capture(work):
    rng = random.Random(331)
    data = rng.randbytes(210431)
    name = "/logs/Δ 17 & 18.bin"
    (work / "bytes").write_bytes(data)
    image = work / "card.img"
    manifest = work / "card.atoll"
    manifest.write_text(
        "volume\tfloppy:360\t--label=ROUTE\n"
        "bad\t95\t3\n"
        "bad\t170\t5\n"
        "dir\t/logs\n"
        f"file\tbytes\t{name}\n"
    )
    atoll("build", manifest, image)
    report = work / "snapshot.json"
    atoll("snapshot", image, report, "--include=" + name)
    text = report.read_text()
    snap = json.loads(text)
    assert "&" not in text and "image" not in snap
    assert bytes.fromhex(snap["payloads"]["2"]) == data
    raw = image.read_bytes()
    item = snap["entries"][1]
    assert item["path"] == name and item["parent"] == 1
    assert item["runs"] == 3 and snap["fragmented"] == 1
    first, length = struct.unpack_from("<HI", raw, item["record"] + 26)
    assert first == item["first"] and length == item["size"] == len(data)
    cursor = 0
    pieces = []
    for span in snap["spans"]:
        assert span["start"] == cursor
        cursor += span["count"]
        if span["owner"] == item["id"]:
            pos = span["start"] * snap["sectorBytes"]
            pieces.append((span["logical"], raw[pos:pos + span["bytes"]]))
    assert cursor == snap["sectors"]
    assert b"".join(chunk for _, chunk in sorted(pieces)) == data
    intervals = [(0, 1), (len(data) - 1, 1), (12, len(data) - 701)]
    intervals.extend((offset - 1, 2) for offset, _ in pieces if offset)
    for _ in range(10):
        start = rng.randrange(len(data))
        intervals.append((start, rng.randint(1, len(data) - start)))
    for i, (start, count) in enumerate(intervals):
        out = work / f"part{i}"
        args = ("range", image, name, str(start), str(count))
        atoll(*args, out)
        assert out.read_bytes() == data[start:start + count]
        covered = 0
        for line in rows(*args):
            offset = int(line["image_offset"])
            n = int(line["bytes"])
            assert int(line["file_offset"]) == start + covered
            assert divmod(offset, 512) == (int(line["first_sector"]), int(line["sector_offset"]))
            assert (offset + n - 1) // 512 == int(line["last_sector"])
            assert raw[offset:offset + n] == data[start + covered:start + covered + n]
            covered += n
        assert covered == count
    print(len(intervals), "logical windows crossed a three-run file and matched physical sector reads")


def bounds(work):
    source = work / "large"
    source.write_bytes(b"X" * 1048577)
    atoll("format", "floppy:1440", work / "base.img")
    image = work / "large.img"
    atoll("put", work / "base.img", "/DATA", source, image)
    target = work / "oversize.html"
    for flag in ("--include=/DATA", "--embed"):
        assert "1 MiB" in atoll("view", image, target, flag, expected=2)
        assert not target.exists()
    atoll("view", image, target)
    atoll("view", image, target, expected=3)
    print("Selected and full-image byte budgets blocked oversized exports before file creation")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        capture(Path(folder))
        bounds(Path(folder))
