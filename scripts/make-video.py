#!/usr/bin/env python3
"""Builds demo/dani-g2-demo.mp4: 1080p, voice-over, animated ring.
Needs: npx tsx scripts/render-frames.ts /tmp/fr first, piper-tts with a voice model (PIPER_MODEL), ffmpeg, Pillow.
Voice-over text is demo/voiceover.json (same lines as demo/narration.md). Frames come from the app's own HUD renderer;
the desktop-link frames are the app reading the real reference backend (server/) over HTTP."""
import json, os, subprocess, sys, wave, textwrap
from PIL import Image, ImageDraw, ImageFont

FR = sys.argv[1] if len(sys.argv) > 1 else '/tmp/fr'
WORK = '/tmp/vid'
MODEL = os.environ.get('PIPER_MODEL', os.path.expanduser('~/piper/en_US-lessac-medium.onnx'))
W, H, S = 576, 288, 3
os.makedirs(WORK, exist_ok=True)
man = json.load(open(f'{FR}/manifest.json'))
flow = {s['name']: s for s in json.load(open('demo/flow.json'))}
lan_caps = {l['name']: l['caption'] for l in json.load(open('demo/lan.json'))}
vo = json.load(open('demo/voiceover.json'))
font = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 36)

def gray_to_img(g: bytes) -> Image.Image:
    im = Image.frombytes('L', (W, H), g)
    rgb = Image.merge('RGB', (Image.new('L', (W, H), 0), im, Image.new('L', (W, H), 0)))
    return rgb.resize((W * S, H * S), Image.NEAREST)

def compose(glasses: Image.Image, caption: str, path: str):
    can = Image.new('RGB', (1920, 1080), (0, 0, 0))
    d = ImageDraw.Draw(can)
    x0, y0 = (1920 - W * S) // 2, 36
    d.rectangle([x0 - 6, y0 - 6, x0 + W * S + 5, y0 + H * S + 5], outline=(26, 58, 26), width=3)
    can.paste(glasses, (x0, y0))
    lines = textwrap.wrap(caption, 78)[:3]
    y = 950
    for ln in lines:
        w = d.textlength(ln, font=font)
        d.text(((1920 - w) / 2, y), ln, font=font, fill=(235, 235, 235))
        y += 50
    can.save(path)

def tts(text: str, path: str) -> float:
    text = text.replace('Dani', 'Danny')  # spoken form; captions keep Dani
    subprocess.run([sys.executable, '-m', 'piper', '-m', MODEL, '-f', path, '--length-scale', '0.9', '--', text], check=True, capture_output=True)
    with wave.open(path) as w:
        return w.getnframes() / w.getframerate()

# frames per step
by_step = {}
for m in man:
    by_step.setdefault(m['step'], []).append(m)

clips = []  # (png, duration)
audio_parts = []  # (wav, start)
t = 0.0
n = 0
ANIM = 1 / 24
for gi, g in enumerate(vo):
    wav = f'{WORK}/vo{gi}.wav'
    D = tts(g['text'], wav) + 0.5
    seq = []  # (image, caption, fixed_duration or None)
    if 'steps' in g:
        for name in g['steps']:
            cap = flow[name]['caption'] if name in flow else lan_caps.get(name, flow['brief']['caption'])
            if name == 'intro':
                for m in by_step['intro']:
                    seq.append((m['f'], flow['brief']['caption'], ANIM))
                continue
            for m in by_step.get(name, []):
                seq.append((m['f'], cap, ANIM if m['role'] == 'anim' else None))
    fixed = sum(d for _, _, d in seq if d)
    finals = [s for s in seq if s[2] is None]
    per = max((D - fixed) / max(1, len(finals)), 1.1)
    start = t
    for f, cap, d in seq:
        png = f'{WORK}/c{n:05d}.png'
        n += 1
        compose(gray_to_img(open(f, 'rb').read()), cap, png)
        dur = d or per
        clips.append((png, dur))
        t += dur
    audio_parts.append((wav, start))

with open(f'{WORK}/list.txt', 'w') as fh:
    for png, dur in clips:
        fh.write(f"file '{png}'\nduration {dur:.4f}\n")
    fh.write(f"file '{clips[-1][0]}'\n")

# one audio track with each line placed at its group start
total = t + 0.5
sr = 22050
buf = bytearray(int(total * sr) * 2)
for wav, start in audio_parts:
    with wave.open(wav) as w:
        assert w.getframerate() == sr and w.getnchannels() == 1
        data = w.readframes(w.getnframes())
    off = int(start * sr) * 2
    buf[off:off + len(data)] = data
with wave.open(f'{WORK}/vo.wav', 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(sr); w.writeframes(bytes(buf))

out = 'demo/dani-g2-demo.mp4'
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', f'{WORK}/list.txt', '-i', f'{WORK}/vo.wav',
                '-vf', 'fps=30,format=yuv420p', '-c:v', 'libx264', '-preset', 'fast', '-threads', '1', '-x264-params', 'rc-lookahead=10:ref=2', '-crf', '12', '-tune', 'animation', '-c:a', 'aac', '-b:a', '160k',
                '-shortest', '-movflags', '+faststart', out], check=True)
print(f'wrote {out}, {t:.1f}s')
