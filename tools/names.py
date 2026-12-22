import tempfile
from pathlib import Path

from edits import Workshop
from interop import atoll, rows, run, validation


def directory(shop):
    return {entry["path"]: entry for entry in rows("tree", shop.disk)}


def exchange(work):
    shop = Workshop(work, "floppy:1440")
    prefix = "/Field records"
    run("mmd", "-i", shop.disk, "::" + prefix)
    for name in ("café.txt", "資料.txt", "Mixed.Case.txt", "123456789.csv", "Δοκιμή.md"):
        path = prefix + "/" + name
        run("mcopy", "-i", shop.disk, "package.blood", "::" + path)
        assert path in directory(shop)
        shop.verify(path, Path("package.blood").read_bytes())
    original = directory(shop)
    old = prefix + "/資料.txt"
    host = work / "found.txt"
    path = "/" + original[prefix]["alias"] + "/" + original[old]["alias"]
    atoll("get", shop.disk, path, host)
    assert host.read_bytes() == Path("package.blood").read_bytes()
    shop.write(path, b"new data", "replace")
    shop.verify(old, b"new data")
    assert directory(shop)[old]["alias"] == original[old]["alias"]
    shop.advance("mkdir", "/Archives")
    shop.advance("mkdir", prefix + "/Summer")
    assert "subtree" in shop.advance("move", prefix, prefix + "/Summer/Test", expected=2)
    assert "exists" in shop.advance("move", prefix, "/archives", expected=2)
    dest = "/Archives/Collecte été"
    shop.advance("move", prefix, dest)
    shop.verify(dest + "/資料.txt", b"new data")
    assert directory(shop)[dest]["start"] == original[prefix]["start"]
    shop.advance("move", dest, "/Archive")
    shop.advance("move", "/Archive/資料.txt", "/Archive/測定データ.txt")
    shop.verify("/Archive/測定データ.txt", b"new data")
    shop.release("/Archive/測定データ.txt")
    validation(shop.disk)
    print("Verified imported OEM and long names, mixed path lookup and populated directory moves")


def boundaries(work):
    shop = Workshop(work, "floppy:1440")
    shop.advance("mkdir", "/LOG")
    shop.write("/OTHER", b"separator")
    for n in range(1, 13):
        path = f"/LOG/September day {n}.csv"
        shop.write(path, bytes([n]))
        entry = directory(shop)[path]
        stem = "SEPTEM" if n < 10 else "SEPTE"
        assert entry["alias"] == f"{stem}~{n}.CSV"
        shop.verify(path, bytes([n]))
    assert int(directory(shop)["/LOG"]["runs"]) > 1
    name = "測" * 251 + ".txt"
    shop.write("/LOG/" + name, b"long")
    shop.verify("/LOG/" + name, b"long")
    validation(shop.disk)
    assert "255" in shop.write("/LOG/" + name + "a", b"too long", expected=2)
    split = "123456789012🌱.txt"
    shop.write("/" + split, b"non-BMP")
    raw = shop.disk.read_bytes()[19 * 512:33 * 512]
    records = [raw[i:i+32] for i in range(0, len(raw), 32) if raw[i + 11] == 15]
    assert len(records) == 2
    units = b"".join(row[1:11] + row[14:26] + row[28:] for row in reversed(records))
    assert units.decode("utf-16-le").split("\x00")[0] == split
    assert "/" + split in directory(shop)
    print("Verified 12 colliding aliases, 255-unit name, split surrogate pair and fragmented directory")


if __name__ == "__main__":
    for exercise in (exchange, boundaries):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
