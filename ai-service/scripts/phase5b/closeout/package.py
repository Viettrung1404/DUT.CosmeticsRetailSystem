"""Build the reviewed file:// packet bundle from an explicit public allowlist."""

import argparse
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

from scripts.phase5b.closeout.annotations import Export, review
from scripts.phase5b.closeout.review import OUT, PACK, canonical, read, require

PUBLIC = (
    "index.html",
    "style.css",
    "annotation.js",
    "HUONG_DAN.md",
    "blind-review-v2.json",
    "annotation-export.schema.json",
    "packet.js",
)
ARCHIVE = OUT / "glowup-annotation-v2.zip"


def files():
    packet = review()
    js = b"window.GLOWUP_REVIEW = " + canonical(packet) + b";\n"
    require((PACK / "packet.js").read_bytes() == js, "Embedded packet differs")
    require(
        read(PACK / "annotation-export.schema.json") == Export.model_json_schema(),
        "Export schema differs from importer",
    )
    return {n: (PACK / n).read_bytes() for n in PUBLIC}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--write-new", action="store_true")
    mode.add_argument("--refresh-ui", action="store_true")
    args = parser.parse_args()
    if args.write_new:
        js = PACK / "packet.js"
        require(not ARCHIVE.exists() and not js.exists(), "Package already exists")
        with js.open("xb") as out:
            out.write(b"window.GLOWUP_REVIEW = " + canonical(review()) + b";\n")
    if args.write_new or args.refresh_ui:
        if args.refresh_ui:
            with ZipFile(ARCHIVE) as previous:
                require(
                    previous.read("blind-review-v2.json")
                    == (PACK / "blind-review-v2.json").read_bytes(),
                    "A changed review packet needs a new package version",
                )
        bundle = BytesIO()
        with ZipFile(bundle, "w") as archive:
            for name, content in files().items():
                archive.writestr(
                    ZipInfo(name), content, compress_type=ZIP_DEFLATED, compresslevel=9
                )
        ARCHIVE.write_bytes(bundle.getvalue())
    with ZipFile(ARCHIVE) as archive:
        expected = files()
        require(archive.namelist() == list(expected), "Unexpected annotator ZIP contents")
        require(all(archive.read(name) == raw for name, raw in expected.items()), "Archive drift")
    print(Path(ARCHIVE).name, "public allowlist verified")


if __name__ == "__main__":
    main()
