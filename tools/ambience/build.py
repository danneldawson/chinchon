#!/usr/bin/env python3
"""Build public/ambience.m4a (one mono sprite) and public/ambience.json (clip map).
Sources: Freesound previews (fs:<id>, CC0 only) in $SRC/fsnd/<id>.mp3, Kenney packs
(CC0) unzipped in $SRC/casino and $SRC/rpg-audio. Re-run after editing clips.txt."""
import json, os, subprocess, sys, tempfile
SRC = os.environ.get('SRC', '/tmp')
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', '..', 'public')
SR, GAP = 22050, 0.35
def path(src):
    kind, name = src.split(':')
    return {'fs': f'{SRC}/fsnd/{name}.mp3', 'kenney-casino': f'{SRC}/casino/Audio/{name}.ogg',
            'kenney-rpg': f'{SRC}/rpg-audio/Audio/{name}.ogg'}[kind]
tmp = tempfile.mkdtemp()
parts, clips, t = [], {}, 0.0
silence = os.path.join(tmp, 'gap.wav')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', f'anullsrc=r={SR}:cl=mono', '-t', str(GAP), '-c:a', 'pcm_s16le', silence], check=True)
parts.append(silence); t += GAP
for i, line in enumerate(l for l in open(os.path.join(HERE, 'clips.txt')) if l.strip() and not l.startswith('#')):
    name, src, start, dur = line.split()
    out = os.path.join(tmp, f'{i}.wav')
    cut = ['-ss', start] + (['-t', dur] if float(dur) > 0 else [])
    # mono, 22 kHz, peak-normalised, 15 ms fades so clips never click
    probe = subprocess.run(['ffmpeg', '-hide_banner'] + cut + ['-i', path(src), '-af', 'volumedetect', '-f', 'null', '-'], capture_output=True, text=True).stderr
    peak = float(probe.split('max_volume:')[1].split('dB')[0])
    d = float(dur) if float(dur) > 0 else float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path(src)], capture_output=True, text=True).stdout)
    af = f'volume={-1 - peak}dB,afade=t=in:d=0.015,afade=t=out:st={max(0, d - 0.06)}:d=0.06'
    subprocess.run(['ffmpeg', '-loglevel', 'error', '-y'] + cut + ['-i', path(src), '-ac', '1', '-ar', str(SR), '-af', af, '-c:a', 'pcm_s16le', out], check=True)
    real = float(subprocess.run(['ffprobe', '-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', out], capture_output=True, text=True).stdout)
    clips.setdefault(name, []).append([round(t, 3), round(real, 3)])
    parts += [out, silence]; t += real + GAP
lst = os.path.join(tmp, 'list.txt')
open(lst, 'w').write(''.join(f"file '{p}'\n" for p in parts))
wav = os.path.join(tmp, 'all.wav')
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', lst, '-c:a', 'pcm_s16le', wav], check=True)
subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', wav, '-c:a', 'aac', '-b:a', '24k', '-movflags', '+faststart', os.path.join(OUT, 'ambience.m4a')], check=True)
json.dump(clips, open(os.path.join(OUT, 'ambience.json'), 'w'), separators=(',', ':'))
print(round(t, 1), 's;', os.path.getsize(os.path.join(OUT, 'ambience.m4a')), 'bytes;', {k: len(v) for k, v in clips.items()})
