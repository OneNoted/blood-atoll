import csv
import os
import re
import subprocess
import tempfile
from pathlib import Path


def run(*args, expected=0):
    result = subprocess.run(
        args, capture_output=True, env=dict(os.environ, LC_ALL="C.UTF-8", MTOOLSRC="/dev/null")
    )
    if result.returncode != expected:
        raise AssertionError((args, result.returncode, result.stdout[:512], result.stderr[:512]))
    return result.stdout.decode() if not expected else result.stderr.decode()


def atoll(*args, expected=0):
    return run("transfusion", "run", "--", *args, expected=expected)


def validation(disk):
    report = run("fsck.fat", "-vn", disk)

    def number(field):
        return int(re.search(r"(\d+) " + field, report).group(1))

    layout = atoll("info", disk)
    assert f"FAT{number('bit entries')} " in layout
    assert f"{number('data clusters')} clusters of {number('bytes per cluster')} bytes" in layout
    assert f"sector {re.search('Data area starts .+sector ([0-9]+)', report)[1]} " in layout
    used = int(re.search(r"(\d+)/\d+ clusters", report)[1])
    counts = {row[0]: int(row[1]) for row in (line.split() for line in atoll("space", disk).splitlines())}
    assert used == counts["Allocated"] + counts["Bad"]
    assert used + counts["Free"] == number("data clusters")
    return number("bytes per cluster")


def rows(*args):
    return list(csv.DictReader(atoll(*args).splitlines(), delimiter="\t"))


def imported(work, name, size, *flags):
    disk = work / f"{name}.img"
    run("mkfs.fat", "--invariant", "-C", "-n", "WORK", *flags, disk, str(size))
    unit = validation(disk)
    run("mmd", "-i", disk, "::/ROT")
    run("mmd", "-i", disk, "::/ROT/TEST")
    source = work / "input"
    source.write_bytes(bytes(unit * 3))
    run("mcopy", "-i", disk, source, "::/PAD")
    run("mcopy", "-i", disk, source, "::/KEEP")
    run("mdel", "-i", disk, "::/PAD")
    payload = bytes(range(256)) * 300 + b"END\x00"
    source.write_bytes(payload)
    run("mcopy", "-i", disk, source, "::/ROT/TEST/data.bin")
    source.write_bytes(b"")
    run("mcopy", "-i", disk, source, "::/EMPTY")
    run("mcopy", "-i", disk, source, "::/Long Label File.dat")
    validation(disk)
    check = atoll("check", disk)
    assert f"4 files, 2 directories, {unit * 3 + len(payload)} payload bytes" in check, check
    target = "/ROT/TEST/DATA.BIN"
    tree = {row["path"].upper(): row for row in rows("tree", disk)}
    assert int(tree[target]["bytes"]) == len(payload)
    assert tree["/EMPTY"]["start"] == "0"
    pieces = rows("extents", disk, target)
    assert len(pieces) == int(tree[target]["runs"]) and len(pieces) > 1
    rebuilt = bytearray()
    with disk.open("rb") as stream:
        for piece in pieces:
            assert len(rebuilt) == int(piece["file_offset"])
            stream.seek(int(piece["image_offset"]))
            rebuilt.extend(stream.read(int(piece["bytes"])))
    assert rebuilt == payload
    output = work / f"{name}.bin"
    atoll("get", disk, target, output)
    atoll("get", disk, "/EMPTY", output, expected=3)
    assert output.read_bytes() == payload
    empty = work / f"{name}.empty"
    atoll("get", disk, "/empty", empty)
    assert empty.read_bytes() == b""
    atoll("get", disk, "/ROT", work / "invalid", expected=2)
    assert not (work / "invalid").exists()
    print(name, "verified", len(payload), "bytes in", len(pieces), "extents")
    return disk


def damaged(work, floppy):
    clean = bytearray(floppy.read_bytes())
    disk = work / "broken.img"

    def reject(expected, *patches):
        data = clean.copy()
        for offset, value in patches:
            data[offset] = value
        disk.write_bytes(data)
        message = atoll("check", disk, expected=2)
        assert expected in message, message
        assert disk.read_bytes() == data

    reject("signature", (510, 0))
    reject("sector size", (12, 0))
    reject("cluster size", (13, 0))
    reject("tables disagree", (515, 0))
    reject("media descriptor", (512, 248), (5120, 248))
    reject("cycle", (515, 2), (5123, 2), (516, clean[516] & 240), (5124, clean[5124] & 240))
    reject("dot link", (33 * 512 + 26, 3))
    reject("unreachable", (19 * 512 + 32, 229))
    link = work / "link.img"
    link.symlink_to(disk)
    for path in (work, link):
        assert "regular file" in atoll("info", path, expected=2)
    print("Rejected eight FAT12 corruptions, directory and symlink inputs")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        work = Path(folder)
        damaged(work, imported(work, "floppy", 1440))
        imported(work, "drive", 16384, "-F", "16")
        imported(work, "wide", 32768, "-F", "16", "-S", "1024", "-f", "1")
