import subprocess
import sys
import tempfile
from pathlib import Path

PROGRAM = Path(sys.argv[1] if len(sys.argv) > 1 else "build/atoll").resolve()
HERE = Path(__file__).parent
FLAGS = ["cc", "-std=c99", "-pedantic-errors", "-Wall", "-Wextra", "-Werror", "-O2"]


def compiled(work, manifest, source):
    subprocess.run([PROGRAM, "firmware", manifest, work / "station.h"], check=True)
    subprocess.run([PROGRAM, "build", manifest, work / "card.img"], check=True, stdout=subprocess.DEVNULL)
    subprocess.run([*FLAGS, "-ffreestanding", "-x", "c", "-fsyntax-only", work / "station.h"], check=True)
    subprocess.run([*FLAGS, "-I", work, source, "-o", work / "reader"], check=True)


def buoy(work):
    base = HERE.parent.parent / "examples/buoy"
    compiled(work, base / "buoy.atoll", base / "reader.c")
    found = subprocess.check_output([work / "reader"], input=(work / "card.img").read_bytes())
    assert found == (base / "frame.txt").read_bytes()
    print("The buoy's C reader finds its start frame")


def device(work, profile, bad, sector):
    (work / "empty").touch()
    (work / "start").write_bytes(b"PIN" * 400)
    (work / "sample").write_bytes(bytes(range(251)) * 12000 + b"END")
    path = "/Signals/Δ phase.dat"
    lines = [f"volume\t{profile}\t--id=FFFFFFFF", f"bad\t{bad}\t30", "dir\t/Signals", "file\tempty\t/EMPTY", f"file\tsample\t{path}", f"pin\t{sector}\tstart\t/DEVICE"]
    (work / "card.atoll").write_text("\n".join(lines))
    compiled(work, work / "card.atoll", HERE / "device.c")
    for target, content in [(path, "sample"), ("/EMPTY", "empty"), ("/DEVICE", "start")]:
        subprocess.run([work / "reader", work / "card.img", target, work / content], check=True)
    print(profile, "reads back through the C header, with bounds, bus errors and retries")


if __name__ == "__main__":
    for exercise in (buoy, lambda work: device(work, "fat16:4", 4020, 200), lambda work: device(work, "fat32:34", 40000, 68000)):
        with tempfile.TemporaryDirectory() as folder:
            exercise(Path(folder))
