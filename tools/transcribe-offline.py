#!/usr/bin/env python3
"""Convert a user-owned local video or audio file to a plain-text transcript.
Requires local FFmpeg, whisper-cli and a downloaded whisper.cpp model.
No networking or API calls are made by this wrapper.
"""
import argparse
import pathlib
import subprocess
import tempfile

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('media',type=pathlib.Path)
    p.add_argument('--model',required=True,type=pathlib.Path)
    p.add_argument('--whisper',default='whisper-cli')
    p.add_argument('--ffmpeg',default='ffmpeg')
    p.add_argument('--language',default='en')
    p.add_argument('--output',required=True,type=pathlib.Path)
    a=p.parse_args()
    media=a.media.resolve(strict=True);model=a.model.resolve(strict=True);out=a.output.resolve()
    if not media.is_file() or not model.is_file():p.error('Media and model must be files')
    if out.suffix.lower()!='.txt':p.error('Output must end in .txt')
    if out.exists():p.error('Output already exists; choose another filename')
    if not out.parent.is_dir():p.error('Output folder does not exist')
    with tempfile.TemporaryDirectory(prefix='snowfood-') as d:
        wav=pathlib.Path(d)/'audio.wav';stem=pathlib.Path(d)/'transcript'
        subprocess.run([a.ffmpeg,'-nostdin','-v','error','-i',str(media),'-vn','-ar','16000','-ac','1','-c:a','pcm_s16le',str(wav)],check=True)
        subprocess.run([a.whisper,'-m',str(model),'-f',str(wav),'-l',a.language,'-otxt','-of',str(stem)],check=True)
        text=stem.with_suffix('.txt').read_text(encoding='utf-8').strip()
        if not text:raise SystemExit('No speech recognized')
        if len(text)>30000:raise SystemExit('Transcript exceeds 30,000 characters; transcribe shorter clips')
        with out.open('x',encoding='utf-8') as f:f.write(text+'\n')
    print(f'Transcript saved: {out}')
if __name__=='__main__':main()
