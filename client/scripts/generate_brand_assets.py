"""Generate web favicons and Android launcher icons from the brand logo."""
from __future__ import annotations

from pathlib import Path

from PIL import Image

SRC = Path(
    r"C:\Users\ASPIRE\.cursor\projects\d-Myproject-starmediacrm\assets"
    r"\A1F1A632-AF66-44B4-ACDF-D900A2620F53-5f3aa0f7-2324-408c-85ce-6893e3b350fb.png"
)
PUB = Path(r"d:\Myproject\starmediacrm\client\public")
ANDROID_RES = Path(r"d:\Myproject\starmediacrm\client\android\app\src\main\res")
IMAGES = PUB / "images"


def fit_square(img: Image.Image, size: int, bg=(255, 255, 255, 255)) -> Image.Image:
    """Contain the full image in a square — no crop, zoom, or stretch."""
    canvas = Image.new("RGBA", (size, size), bg)
    fitted = img.copy()
    fitted.thumbnail((size, size), Image.Resampling.LANCZOS)
    x = (size - fitted.width) // 2
    y = (size - fitted.height) // 2
    canvas.paste(fitted, (x, y), fitted)
    return canvas


def fit_box(img: Image.Image, w: int, h: int, bg=(255, 255, 255, 255)) -> Image.Image:
    canvas = Image.new("RGBA", (w, h), bg)
    fitted = img.copy()
    fitted.thumbnail((w, h), Image.Resampling.LANCZOS)
    x = (w - fitted.width) // 2
    y = (h - fitted.height) // 2
    canvas.paste(fitted, (x, y), fitted)
    return canvas


def main() -> None:
    IMAGES.mkdir(parents=True, exist_ok=True)
    src = Image.open(SRC).convert("RGBA")

    master = fit_square(src, 1024)
    master.convert("RGB").save(PUB / "brand-logo.png", "PNG", optimize=True)
    src.convert("RGB").save(PUB / "brand-logo-source.jpg", "JPEG", quality=95)
    master.save(IMAGES / "starmedia_logo.png", "PNG", optimize=True)
    master.convert("RGB").save(IMAGES / "starmedia_logo.webp", "WEBP", quality=92, method=6)

    favicon_sizes = {
        "favicon-16.png": 16,
        "favicon-32.png": 32,
        "favicon-48.png": 48,
        "favicon-96.png": 96,
        "favicon-192.png": 192,
        "favicon-512.png": 512,
        "favicon.png": 48,
    }
    for name, size in favicon_sizes.items():
        fit_square(src, size).save(PUB / name, "PNG", optimize=True)

    fit_square(src, 180).save(PUB / "apple-touch-icon.png", "PNG", optimize=True)

    ico_sizes = [16, 32, 48]
    ico_images = [fit_square(src, s) for s in ico_sizes]
    ico_images[0].save(
        PUB / "favicon.ico",
        format="ICO",
        sizes=[(s, s) for s in ico_sizes],
        append_images=ico_images[1:],
    )

    fit_box(src, 1200, 630).convert("RGB").save(PUB / "og-image.png", "PNG", optimize=True)

    densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }
    fg_densities = {
        "mipmap-mdpi": 108,
        "mipmap-hdpi": 162,
        "mipmap-xhdpi": 216,
        "mipmap-xxhdpi": 324,
        "mipmap-xxxhdpi": 432,
    }

    for folder, size in densities.items():
        out_dir = ANDROID_RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        icon = fit_square(src, size)
        icon.save(out_dir / "ic_launcher.png", "PNG", optimize=True)
        icon.save(out_dir / "ic_launcher_round.png", "PNG", optimize=True)

    for folder, size in fg_densities.items():
        out_dir = ANDROID_RES / folder
        out_dir.mkdir(parents=True, exist_ok=True)
        # Full square logo (with its white padding) — no center-crop zoom.
        fit_square(src, size).save(out_dir / "ic_launcher_foreground.png", "PNG", optimize=True)

    splash = fit_square(src, 512)
    splash_targets = [
        "drawable/splash.png",
        "drawable-port-mdpi/splash.png",
        "drawable-port-hdpi/splash.png",
        "drawable-port-xhdpi/splash.png",
        "drawable-port-xxhdpi/splash.png",
        "drawable-port-xxxhdpi/splash.png",
        "drawable-land-mdpi/splash.png",
        "drawable-land-hdpi/splash.png",
        "drawable-land-xhdpi/splash.png",
        "drawable-land-xxhdpi/splash.png",
        "drawable-land-xxxhdpi/splash.png",
    ]
    for rel in splash_targets:
        path = ANDROID_RES / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        splash.save(path, "PNG", optimize=True)

    print(f"source={src.size}")
    print("web + android brand assets written")


if __name__ == "__main__":
    main()
