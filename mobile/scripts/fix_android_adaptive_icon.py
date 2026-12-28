"""Keep Android adaptive icons full-bleed after @capacitor/assets generate.

capacitor-assets writes a 16.7% inset around both adaptive layers. Combined
with the padded icon-foreground.png that inset shrinks the neon ring a second
time. This rewrite points the launcher XML at the mipmaps directly.
"""
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
XML = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""
ANYDPI = ROOT / "android" / "app" / "src" / "main" / "res" / "mipmap-anydpi-v26"


def main() -> None:
    ANYDPI.mkdir(parents=True, exist_ok=True)
    for name in ("ic_launcher.xml", "ic_launcher_round.xml"):
        (ANYDPI / name).write_text(XML, encoding="utf-8")
        print("wrote", ANYDPI / name)


if __name__ == "__main__":
    main()
