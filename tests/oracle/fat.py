import csv
import os
import random
import re
import subprocess
import sys
import tempfile
from pathlib import Path

PROGRAM = Path(sys.argv[1] if len(sys.argv) > 1 else "build/atoll").resolve()
ENVIRONMENT = dict(os.environ, LC_ALL="C.UTF-8", MTOOLSRC="/dev/null", MTOOLS_SKIP_CHECK="1")


def run(*args, expected=0):
    done = subprocess.run([str(arg) for arg in args], capture_output=True, env=ENVIRONMENT)
    if done.returncode != expected:
        raise AssertionError((args, done.returncode, done.stdout[-600:], done.stderr[-600:]))
    return done.stdout.decode()


def atoll(*args, expected=0):
    return run(PROGRAM, *args, expected=expected)


def rows(*args):
    return list(csv.DictReader(atoll(*args).splitlines(), delimiter="\t", quoting=csv.QUOTE_NONE))


def agree(disk):
    report = run("fsck.fat", "-vn", disk)
    used, total = map(int, re.search(r"(\d+)/(\d+) clusters", report).groups())
    info = atoll("info", disk)
    counted = sum(int(number) for number in re.findall(r"^(?:used|bad) .* in (\d+) cluster", info, re.M))
    assert (counted, total) == (used, int(re.search(r"(\d+) clusters of", info)[1])), report + info
    assert atoll("check", disk).splitlines()[-1].startswith("sound: ")


def same_files(disk, files, work):
    entries = {row["path"]: row for row in rows("list", disk)}
    assert {path for path, row in entries.items() if row["kind"] == "file"} == set(files)
    raw = disk.read_bytes()
    for path, content in files.items():
        copy = work / "copy"
        run("mcopy", "-n", "-i", disk, "::" + path, copy)
        assert copy.read_bytes() == content, path
        copy.unlink()
        extents = rows("extents", disk, path)
        assert b"".join(raw[int(e["image_byte"]):][:int(e["bytes"])] for e in extents) == content


def foreign_images(work):
    breaks = 0
    for name, size, flags in [("floppy", 1440, []), ("fat16", 16384, ["-F", "16"]), ("wide", 32768, ["-F", "16", "-S", "1024", "-f", "1"]), ("fat32", 40960, ["-F", "32"])]:
        disk = work / f"{name}.img"
        run("mkfs.fat", "--invariant", "-C", "-n", "WORK", *flags, disk, size)
        source = work / "source"
        run("mmd", "-i", disk, "::/ROT", "::/ROT/Inner folder")
        contents = {"/PAD": bytes(9000), "/KEEP": b"k" * 9000, "/ROT/Inner folder/data.bin": bytes(range(256)) * 300 + b"END", "/EMPTY": b"", "/Å long name: no.txt".replace(":", ""): b"text"}
        for path, content in contents.items():
            if path.startswith("/ROT"):
                run("mdel", "-i", disk, "::/PAD")
            source.write_bytes(content)
            run("mcopy", "-i", disk, source, "::" + path)
        del contents["/PAD"]
        agree(disk)
        same_files(disk, contents, work)
        breaks += int(re.search(r"with (\d+) break", atoll("fragments", disk))[1])
    assert breaks > 0
    print("Images made by mkfs.fat and mtools read the same in Atoll")


def own_images(work):
    dice = random.Random(41)
    names = ["/a", "/B.TXT", "/Långt namn.txt", "/dir/x", "/dir/A longer name than DOS likes.data", "/dir/sub/deep", "/dir/sub/測定値.csv"]
    for profile in ["floppy:360", "floppy:1440", "fat16:8", "fat32:34"]:
        disk = work / "0.img"
        atoll("format", profile, disk, "--label", "LAB", "--id", "1FA0B307")
        files, number = {}, 0
        source = work / "source"

        def step(*command, options=()):
            nonlocal disk, number
            number += 1
            following = work / f"{number}.img"
            atoll(command[0], disk, *command[1:], following, *options)
            disk.unlink()
            disk = following

        step("mkdir", "/dir")
        step("mkdir", "/dir/sub")
        for _ in range(40):
            path = dice.choice(names)
            if path in files and dice.random() < 0.5:
                step("remove", path)
                del files[path]
                continue
            content = dice.randbytes(dice.choice([0, 1, 511, 4096, 30000]))
            source.write_bytes(content)
            step("put", path, source, options=["--replace"] if path in files else [])
            files[path] = content
        agree(disk)
        same_files(disk, files, work)
        step("move", "/dir/sub", "/Moved folder")
        files = {path.replace("/dir/sub", "/Moved folder"): content for path, content in files.items()}
        step("label", options=["--label", "NEW LAB"])
        agree(disk)
        same_files(disk, files, work)
        listing = run("mdir", "-i", disk, "::")
        assert "NEW LAB" in listing and "1FA0-B307" in listing
        packed = work / "packed.img"
        atoll("repack", disk, "fat16:16", packed)
        agree(packed)
        same_files(packed, files, work)
        for path in (disk, packed):
            path.unlink()
    print("Images made and changed by Atoll satisfy fsck.fat and read the same in mtools")


def built_images(work):
    (work / "data.bin").write_bytes(random.Random(3).randbytes(100_000))
    (work / "start").write_bytes(b"start")
    for profile, sector in [("floppy:720", 100), ("fat16:4", 200), ("fat32:34", 3000)]:
        manifest = work / "card.atoll"
        manifest.write_text(f"volume\t{profile}\t--label=CARD\nbad\t30\t5\ndir\t/Data folder\nfile\tdata.bin\t/Data folder/data.bin\npin\t{sector}\tstart\t/START\t+RS\n")
        disk = work / f"{sector}.img"
        atoll("build", manifest, disk)
        atoll("verify", manifest, disk)
        agree(disk)
        assert disk.read_bytes()[sector * 512:][:5] == b"start"
        assert re.search(r"\bS\s*R\b", run("mattrib", "-i", disk, "::/START"))
    print("Images built from a manifest satisfy fsck.fat, with pinned files and bad clusters")


def damaged_images(work):
    disk, broken, fixed = work / "100.img", work / "broken.img", work / "fixed.img"
    clean = disk.read_bytes()
    damage = {"mirror": [(515, 0)], "folder": [(14 * 512 + 26, 9)], "entry": [(7 * 512 + 64, 0xE5)]}
    for name, patches in damage.items():
        data = bytearray(clean)
        for at, byte in patches:
            data[at] = byte
        broken.write_bytes(data)
        atoll("check", broken, expected=1)
        run("fsck.fat", "-n", broken, expected=1)
    broken.write_bytes(clean[:515] + b"\0" + clean[516:])
    atoll("repair", broken, fixed, "--table", "2")
    assert fixed.read_bytes() == clean
    print("Atoll and fsck.fat object to the same damage")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as folder:
        for exercise in (foreign_images, own_images, built_images, damaged_images):
            exercise(Path(folder))
