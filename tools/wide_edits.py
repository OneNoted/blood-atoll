import struct
import tempfile
from pathlib import Path

from interop import atoll, rows, run, validation
from wide import write_at


def require_fresh(disk):
    validation(disk)
    assert "Warning" not in atoll("check", disk)
    with disk.open("rb") as stream:
        primary = stream.read(1024)
        stream.seek(6 * 512)
        shadow = stream.read(1024)
        assert primary[:512] == shadow[:512]
        assert primary[1000:1008] == shadow[1000:1008]
        assert struct.unpack_from("<I", primary, 1000)[0] < 2**32 - 1


def grow(work):
    disk = work / "original.img"
    run("mkfs.fat", "-F", "32", "--invariant", "-C", disk, "65536")
    write_at(disk, 512 + 492, struct.pack("<I", 70000))
    run("mmd", "-i", disk, "::/UP")
    run("mcopy", "-i", disk, "README.md", "::/MANUAL")
    empty = work / "EMPTY"
    empty.touch()
    for i in range(14):
        run("mcopy", "-i", disk, empty, f"::/ITEM{i}")
    high = {r["path"]: int(r["start"]) for r in rows("tree", disk)}
    assert high["/UP"] > 65535 and high["/MANUAL"] > 65535
    write_at(disk, 512 + 180, b"RESERVED")
    write_at(disk, 7 * 512 + 360, b"KEEP")
    labeled = work / "label.img"
    atoll("volume", disk, labeled, "--label=ORCHARD", "--id=F00100FE")
    require_fresh(labeled)
    assert "ORCHARD" in run("mdir", "-i", labeled, "::/")
    assert "ORCHARD" not in run("mdir", "-i", disk, "::/")

    def change(src, op, *args):
        path = work / f"{op}-{src.name}"
        atoll(op, src, *args, path)
        require_fresh(path)
        src.unlink()
        return path

    current = change(labeled, "mkdir", "/Dawn")
    current = change(current, "put", "/Dawn/LOW", "package.blood")
    current = change(current, "move", "/Dawn", "/UP/NEST")
    run("mdir", "-i", current, "::/UP/NEST")
    current = change(current, "move", "/UP/NEST", "/Field Samples")
    current = change(current, "replace", "/MANUAL", "package.blood")
    low = {r["path"]: int(r["start"]) for r in rows("tree", current)}
    assert 0 < low["/MANUAL"] < 65536
    run("mcopy", "-i", current, "::/MANUAL", work / "copy")
    assert (work / "copy").read_bytes() == Path("package.blood").read_bytes()
    current = change(current, "remove", "/UP")
    cleared = work / "clear.img"
    atoll("volume", current, cleared, "--clear")
    require_fresh(cleared)
    assert "ORCHARD" not in run("mdir", "-i", cleared, "::/")
    with cleared.open("rb") as stream:
        stream.seek(512 + 180)
        assert stream.read(8) == b"RESERVED"
        stream.seek(7 * 512 + 360)
        assert stream.read(4) == b"KEEP"
    print("Grew a full FAT32 root and round-tripped high parent links and label copies")


def packaged(work):
    volume = work / "kit.img"
    manifest = work / "kit.atoll"
    data = bytes(range(255)) * 11
    (work / "input").write_bytes(data)
    manifest.write_text(
        "volume\tfat32:34\t--label=HOT\n"
        "bad\t9\t3\n"
        "pin\t1105\tinput\t/START\n"
        "pin\t68000\tinput\t/END\n"
        + "".join(f"file\tinput\t/Item {index}.dat\n" for index in range(18))
    )
    atoll("build", manifest, volume)
    require_fresh(volume)
    atoll("verify", manifest, volume)
    root = [r for r in rows("map", volume) if r["kind"] == "root"]
    assert len(root) == 2
    for target in ("START", "END", "Item 17.dat"):
        run("mcopy", "-i", volume, f"::/{target}", work / target)
        assert (work / target).read_bytes() == data
    assert "68000" == rows("extents", volume, "/END")[0]["sector"]
    updated = work / "updated.img"
    atoll("set", volume, "/Item 17.dat", updated, "--attr=+R")
    assert "R" in run("mattrib", "-i", updated, "::/Item 17.dat").split("::")[0]
    require_fresh(updated)
    print("Built a split FAT32 root, checked high pinned addresses and edited a tail record")


if __name__ == "__main__":
    for exercise in (grow, packaged):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
