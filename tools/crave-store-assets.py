from pathlib import Path
import cairosvg
from PIL import Image
out=Path('store-assets');out.mkdir(exist_ok=True)
logo='<circle cx="54" cy="54" r="32" stroke="#54D6B1" stroke-opacity=".55" stroke-width="2" fill="none"/><circle cx="54" cy="54" r="20" stroke="#54D6B1" stroke-opacity=".8" stroke-width="2" fill="none"/><path d="M54 54 L54 22 A32 32 0 0 1 81.7 38 Z" fill="#54D6B1" opacity=".3"/><path d="M54 31 C45.7 31 39 37.7 39 46 C39 57.2 54 74 54 74 C54 74 69 57.2 69 46 C69 37.7 62.3 31 54 31Z" fill="#FFB547"/><path d="M50.5 38.5v7.2c0 1.6 1 2.9 2.4 3.4v9.4h2.2v-9.4c1.4-.5 2.4-1.8 2.4-3.4v-7.2h-1.6v5.6h-1.2v-5.6h-1.4v5.6h-1.2v-5.6z" fill="#0E1A21"/>'
icon=f'<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 108 108"><rect width="108" height="108" fill="#0E1A21"/>{logo}</svg>'
banner=f'''<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="500" viewBox="0 0 1024 500"><defs><linearGradient id="bg"><stop stop-color="#0E1A21"/><stop offset="1" stop-color="#173D3D"/></linearGradient></defs><rect width="1024" height="500" fill="url(#bg)"/><g stroke="#54D6B1" fill="none" opacity=".14"><circle cx="830" cy="250" r="160"/><circle cx="830" cy="250" r="230"/><circle cx="830" cy="250" r="300"/></g><g transform="translate(680 100) scale(2.75)">{logo}</g><g font-family="DejaVu Sans, sans-serif"><text x="74" y="145" font-size="20" font-weight="bold" letter-spacing="3" fill="#54D6B1">YOUR PERSONAL FOOD MAP</text><text x="70" y="235" font-size="78" font-weight="bold" fill="#F0F8F5">Crave Radar</text><text x="74" y="298" font-size="29" fill="#FFB547">Find your next favorite bite.</text><text x="74" y="374" font-size="22" fill="#B5D3CF">Discover. Save. Crave. Go.</text></g></svg>'''
for filename,svg,size in [('CraveRadar-icon-512.png',icon,(512,512)),('CraveRadar-feature-1024x500.png',banner,(1024,500))]:
 p=out/filename;cairosvg.svg2png(bytestring=svg.encode(),write_to=str(p))
 with Image.open(p) as im:
  assert im.size==size
  im.convert('RGB').save(p,optimize=True)
 assert p.stat().st_size < (1024*1024 if size[0]==512 else 15*1024*1024)
