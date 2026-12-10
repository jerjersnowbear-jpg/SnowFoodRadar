import json, math, struct, zlib
from pathlib import Path
root=Path(__file__).parent/'App/Assets.xcassets'
icon=root/'AppIcon.appiconset'
icon.mkdir(parents=True,exist_ok=True)
(root/'Contents.json').write_text(json.dumps({'info':{'author':'xcode','version':1}}))
(icon/'Contents.json').write_text(json.dumps({'images':[{'filename':'icon.png','idiom':'universal','platform':'ios','size':'1024x1024'}],'info':{'author':'xcode','version':1}}))
def chunk(t,d):
    return struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
n=1024
rows=[]
for y in range(n):
    row=bytearray([0])
    for x in range(n):
        dx=x-512;dy=y-512;r=math.hypot(dx,dy)
        ring=any(abs(r-k)<12 for k in (145,280,390))
        sweep=abs(dx+dy)<10 and dx>0 and r<390
        dot=math.hypot(dx-180,dy+130)<35
        color=(112,235,169) if ring or sweep or dot else (14,26,33)
        row.extend(color)
    rows.append(row)
(icon/'icon.png').write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',n,n,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(b''.join(rows),9))+chunk(b'IEND',b''))
