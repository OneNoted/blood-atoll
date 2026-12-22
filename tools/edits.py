import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation


class Workshop:
    def __init__(self, path, profile):
        self.home = path
        self.number = 0
        self.disk = path / "0.img"
        atoll("format", profile, self.disk, "--label=BUILD")
        self.block = validation(self.disk)

    def advance(self, operation, path, *args, expected=0):
        self.number += 1
        target = self.home / f"{self.number}.img"
        before = self.disk.read_bytes()
        result = atoll(operation, self.disk, path, *args, target, expected=expected)
        assert before == self.disk.read_bytes()
        if expected:
            assert not target.exists()
        else:
            assert len(before) == target.stat().st_size
            self.disk = target
        return result

    def write(self, name, data, operation="put", expected=0):
        src = self.home / "src"
        src.write_bytes(data)
        result = self.advance(operation, name, src, expected=expected)
        assert src.read_bytes() == data
        return result

    def verify(self, name, data):
        check = self.home / f"{self.number}.copy"
        run("mcopy", "-i", self.disk, "::" + name, check)
        assert check.read_bytes() == data
        check.unlink()
        with self.disk.open("rb") as stream:
            for run_data in rows("extents", self.disk, name):
                stream.seek(int(run_data["image_offset"]))
                size = int(run_data["bytes"])
                start = int(run_data["file_offset"])
                assert stream.read(size) == data[start:start + size]
                padding = self.block * int(run_data["clusters"]) - size
                assert stream.read(padding) == bytes(padding)

    def release(self, name):
        runs = rows("extents", self.disk, name)
        self.advance("remove", name)
        with self.disk.open("rb") as stream:
            for part in runs:
                stream.seek(int(part["image_offset"]))
                count = int(part["clusters"]) * self.block
                assert stream.read(count) == bytes(count)


def fragmentation(home):
    shop = Workshop(home, "floppy:360")
    n = shop.block
    capacity = int(atoll("space", shop.disk).split()[1])
    for name in "ABC":
        shop.write(f"/{name}", name.encode() * n * 100)
    shop.release("/A")
    half = bytes(range(256)) * (n * 130 // 256) + b"END"
    shop.write("/D", half)
    shop.verify("/D", half)
    assert len(rows("extents", shop.disk, "/D")) == 2
    full = b"x" * ((capacity - 200) * n)
    shop.write("/D", full, "replace")
    shop.verify("/D", full)
    assert "Free      0 clusters" in atoll("space", shop.disk)
    assert "available" in shop.write("/E", b"a", expected=2)
    assert "available" in shop.write("/D", full + b"b", "replace", expected=2)
    shop.write("/D", b"v" * len(full), "replace")
    shop.verify("/B", b"B" * n * 100)
    shop.verify("/C", b"C" * n * 100)
    shop.verify("/D", b"v" * len(full))
    validation(shop.disk)
    shop.release("/D")
    validation(shop.disk)
    print("Fragmented full-volume replacement, neighbor preservation and released space verified")


def nested(home):
    shop = Workshop(home, "fat16:4")
    shop.advance("mkdir", "/BUILD")
    shop.advance("mkdir", "/build/log")
    shop.write("/build/item", b"outside")
    for slot in range(16):
        shop.write(f"/BUILD/log/T{slot}.bin", bytes([slot]) * (slot + 1))
    records = {row["path"]: row for row in rows("tree", shop.disk)}
    assert records["/BUILD/log"]["runs"] == "2"
    assert "not empty" in shop.advance("remove", "/BUILD/log", expected=2)
    assert "already exists" in shop.write("/BUILD/ITEM", b"new", expected=2)
    shop.release("/build/log/t8.bin")
    shop.write("/BUILD/log/report", b"")
    shop.verify("/BUILD/log/report", b"")
    shop.verify("/BUILD/log/T15.BIN", b"\x0f" * 16)
    shop.verify("/build/item", b"outside")
    validation(shop.disk)
    atoll("put", shop.disk, "/TEST", "README.md", shop.disk, expected=3)
    broken = home / "bad.img"
    snapshot = bytearray(shop.disk.read_bytes())
    snapshot[0x1FE] = 0
    broken.write_bytes(snapshot)
    shop.disk = broken
    shop.advance("mkdir", "/bad", expected=2)
    print("FAT16 split subdirectory growth, slot reuse and preflight checks verified")


if __name__ == "__main__":
    for exercise in (fragmentation, nested):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
