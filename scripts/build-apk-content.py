"""Build install-time media without changing public artwork or web/API code."""
import argparse
import base64
import re
import concurrent.futures
import hashlib
import io
import json
import mimetypes
import shutil
import subprocess
import tempfile
import wave
import zlib
from pathlib import Path

MEDIA = {'.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.wav', '.mp3', '.ogg', '.woff2', '.ttf'}
EXTRA = ('Gereken_icerikler', 'hediyesistemi', 'avatarveduvarkağıdı')

def sources(root):
    found = {}
    for base, prefix in [(root/'frontend', '')] + [(root/name, name+'/') for name in EXTRA]:
        if not base.exists():
            continue
        for path in sorted(base.rglob('*')):
            if path.is_file() and not path.is_symlink() and path.suffix.lower() in MEDIA:
                found[prefix+path.relative_to(base).as_posix()] = path
    return sorted(found.items())


def is_deferred_premium_art(name):
    return re.fullmatch(
        r"shop-lydia-premium/"
        r"(?:frame|profile|entrance|title|bubble)"
        r"-(?:female|male)-[0-9]+"
        r"\.(?:png|jpg|jpeg|webp)",
        name
    ) is not None


def select_install_items(items, defer_premium=False):
    if not defer_premium:
        return list(items)

    return [
        item for item in items
        if not is_deferred_premium_art(item[0])
    ]


def mime(path):
    return {'.svg':'image/svg+xml', '.wav':'audio/wav', '.woff2':'font/woff2'}.get(path.suffix.lower(), mimetypes.guess_type(path.name)[0] or 'application/octet-stream')


def pcm_signature(data):
    with wave.open(io.BytesIO(data)) as w:
        return (
            w.getnchannels(),
            w.getsampwidth(),
            w.getframerate(),
            w.getnframes(),
            w.readframes(w.getnframes())
        )

def lossless_wav(original):
    try:
        expected = pcm_signature(original)
        width = expected[1]

        if width not in (2, 3):
            return None

        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            src = root / "source.wav"
            dst = root / "optimized.flac"
            decoded = root / "decoded.wav"

            src.write_bytes(original)

            subprocess.run([
                "ffmpeg", "-v", "error", "-y",
                "-i", str(src),
                "-map", "0:a:0",
                "-map_metadata", "-1",
                "-c:a", "flac",
                "-compression_level", "8",
                str(dst)
            ], check=True, capture_output=True, timeout=60)

            subprocess.run([
                "ffmpeg", "-v", "error", "-y",
                "-i", str(dst),
                "-c:a",
                "pcm_s16le" if width == 2 else "pcm_s24le",
                str(decoded)
            ], check=True, capture_output=True, timeout=60)

            if pcm_signature(decoded.read_bytes()) != expected:
                return None

            data = dst.read_bytes()

            original_size = min(
                len(original),
                len(zlib.compress(original))
            )

            if len(data) + 32 >= original_size:
                return None

            return data

    except (OSError, ValueError, EOFError,
            wave.Error, subprocess.SubprocessError):
        return None

def pack_one(item, output, lossless_audio=False):
    from PIL import Image, ImageOps
    name, path = item
    original = path.read_bytes()
    digest = hashlib.sha256(original).hexdigest()
    data, kind, extension = original, mime(path), path.suffix.lower()
    if extension in {'.png', '.jpg', '.jpeg', '.webp'}:
        with Image.open(io.BytesIO(original)) as image:
            if not getattr(image, 'is_animated', False):
                image = ImageOps.exif_transpose(image)
                # Atlases need extra resolution; each sheet keeps its aspect ratio.
                edge = 2048 if any(s in name.lower() for s in ('atlas','sprites','symbols','sheet')) else 1024
                image.thumbnail((edge, edge), Image.Resampling.LANCZOS)
                image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
                buf = io.BytesIO()
                image.save(buf, format='WEBP', quality=86, method=4, exact=True)
                # A smaller original below the size limit needs no recompression.
                if len(buf.getvalue()) < len(original) or max(Image.open(io.BytesIO(original)).size) > edge:
                    data, kind, extension = buf.getvalue(), 'image/webp', '.webp'

    if extension == '.wav' and lossless_audio:
        optimized = lossless_wav(original)

        if optimized is not None:
            data = optimized
            kind = 'audio/flac'
            extension = '.flac'

    if extension == '.svg':
        # Some legacy SVGs contain multi-megabyte base64 PNGs. Keep vector/text
        # layers intact, and only optimize those embedded raster payloads.
        def embedded(match):
            payload = base64.b64decode(match.group(1))
            with Image.open(io.BytesIO(payload)) as image:
                if getattr(image, 'is_animated', False):
                    return match.group(0)
                image.thumbnail((1024, 1024), Image.Resampling.LANCZOS)
                image = image.convert('RGBA' if 'A' in image.getbands() or 'transparency' in image.info else 'RGB')
                buf = io.BytesIO()
                image.save(buf, format='WEBP', quality=86, method=4, exact=True)
                if len(buf.getvalue()) >= len(payload):
                    return match.group(0)
                return b'data:image/webp;base64,'+base64.b64encode(buf.getvalue())
        data = re.sub(rb'data:image/(?:png|jpeg|webp);base64,([A-Za-z0-9+/=]+)', embedded, original)
    asset = 'media/'+hashlib.sha256(data).hexdigest()+extension
    target = output/asset
    # Identical source copies can share an install-time asset.
    target.parent.mkdir(parents=True, exist_ok=True)
    if not target.exists():
        target.write_bytes(data)
    return name, {'sha256':digest, 'asset':asset, 'mime':kind}, len(original)

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[1])
    parser.add_argument('--output', type=Path)
    parser.add_argument('--web-index', type=Path)
    parser.add_argument('--workers', type=int, default=2)

    parser.add_argument(
        '--lossless-audio',
        action='store_true',
        help='Opt-in verified lossless WAV compression'
    )

    parser.add_argument(
        '--defer-premium-art',
        action='store_true',
        help='Experimental network-delivered premium artwork'
    )

    args = parser.parse_args()
    if args.lossless_audio and not shutil.which("ffmpeg"):
        parser.error("FFmpeg is required for lossless audio")

    items = sources(args.root)
    if args.web_index:
        files = {name:hashlib.sha256(path.read_bytes()).hexdigest() for name,path in items}
        args.web_index.parent.mkdir(parents=True, exist_ok=True)
        args.web_index.write_text(json.dumps({'schema':1,'files':files},ensure_ascii=False,separators=(',',':'))+'\n')
        print('Web content index:', len(files), flush=True)
    if not args.output:
        return

    all_items = items

    items = select_install_items(
        all_items,
        args.defer_premium_art
    )

    print(
        "Deferred premium references:",
        len(all_items) - len(items),
        flush=True
    )

    if args.output.exists():
        shutil.rmtree(args.output)
    args.output.mkdir(parents=True)
    entries, original = {}, 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=args.workers) as pool:
        for n, (name, entry, length) in enumerate(pool.map(lambda item:pack_one(item,args.output,args.lossless_audio), items), 1):
            entries[name] = entry
            original += length
            if n%200 == 0:
                print('Packed',n,'/',len(items),flush=True)
    (args.output/'index.json').write_text(json.dumps({'schema':1,'files':entries},ensure_ascii=False,separators=(',',':'))+'\n')
    packed = sum(p.stat().st_size for p in args.output.rglob('*') if p.is_file())
    assert packed < 900*1024*1024, 'Install-time media exceeded the 900 MiB budget'
    print(json.dumps({'files':len(entries),'source_bytes':original,'pack_bytes':packed}),flush=True)

if __name__ == '__main__':
    main()
