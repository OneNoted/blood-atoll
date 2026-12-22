import subprocess
import tempfile
from pathlib import Path

from interop import atoll, rows, run


def export(work, manifest, program):
    header = work / "station.h"
    output = work / "reader"
    disk = work / "card.img"
    atoll("firmware", manifest, header)
    atoll("firmware", manifest, header, expected=3)
    atoll("build", manifest, disk)
    atoll("verify", manifest, disk)
    flags = ["cc", "-std=c99", "-pedantic-errors", "-Wall", "-Wextra", "-Werror", "-O2"]
    run(*flags, "-ffreestanding", "-x", "c", "-fsyntax-only", header)
    run(*flags, "-I", work, program, "-o", output)
    return disk, output


def buoy(work):
    base = Path("examples/buoy")
    disk, program = export(work, base / "buoy.atoll", base / "reader.c")
    found = subprocess.check_output([program], input=disk.read_bytes())
    assert found == (base / "frame.txt").read_bytes()
    print("C99 buoy reader matched the pinned startup frame")


def exercise(work, profile):
    manifest = work / "card.atoll"
    (work / "empty").touch()
    payload = work / "sample"
    content = bytes(range(251)) * 12000 + b"END" if profile == "fat16:4" else bytes(range(251)) * 9
    payload.write_bytes(content)
    path = "/Signals/Δ phase.dat"
    lines = [
        f"volume\t{profile}\t--id=FFFFFFFF",
        "dir\t/Signals",
        "file\tempty\t/EMPTY",
        f"file\tsample\t{path}",
    ]
    if profile == "fat16:4":
        lines.extend(["bad\t4020\t30", "pin\t200\tempty-test\t/DEVICE"])
        (work / "empty-test").write_bytes(b"PIN")
    else:
        lines.append("pin\t68000\tsample\t/DEVICE")
    manifest.write_text("\n".join(lines))
    disk, program = export(work, manifest, "tools/device.c")
    if profile == "fat16:4":
        assert len(rows("extents", disk, path)) == 3
    run(program, disk, path, payload)
    run(program, disk, "/EMPTY", work / "empty")
    run(program, disk, "/DEVICE", (work / "empty-test") if profile == "fat16:4" else payload)
    print(profile, "passed fragmented or pinned reads, EOF, invalid bounds, bus failure and retry")


if __name__ == "__main__":
    with tempfile.TemporaryDirectory() as tmp:
        buoy(Path(tmp))
    for target in ("fat16:4", "fat32:34"):
        with tempfile.TemporaryDirectory() as tmp:
            exercise(Path(tmp), target)
