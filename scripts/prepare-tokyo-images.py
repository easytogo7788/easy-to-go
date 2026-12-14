"""Review helpers for the Tokyo photo ledger; all fetched image bytes stay in memory.

Usage (Pillow installed): python3 scripts/prepare-tokyo-images.py APPROVED.json
Input JSON: {"selected": {"tokyo-XX": {...}}, "pending": {"tokyo-XX": "reason"}}.
Each selected record is reviewed Commons metadata, not search output; optional focus
uses [horizontal, vertical] proportions within the image. Never select by search rank alone.
"""
import io
import json
import re
import sys
from datetime import date
from pathlib import Path
from urllib.parse import urlsplit
from urllib.request import Request, urlopen
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
FREE = re.compile(r'https://creativecommons\.org/(?:licenses/by/[1-4]\.0|publicdomain/zero/1\.0)/$')


def encode(row):
    assert FREE.fullmatch(row['license_url'])
    assert row['source_url'].startswith('https://commons.wikimedia.org/wiki/File:')
    assert urlsplit(row['original_url']).hostname == 'upload.wikimedia.org'
    preferred = row.get('download_url',row['original_url'])
    assert urlsplit(preferred).hostname in ('upload.wikimedia.org','thumb.wikimedia.org')
    error = ValueError('No usable source URL')
    # Use Wikimedia's existing thumbnail rendition when available; no large originals are saved.
    for url in dict.fromkeys([preferred,row['original_url']]):
        try:
            req = Request(url,headers={'User-Agent':'EasyToGoResearch/1.0 (attributed location photos)'})
            with urlopen(req,timeout=18) as response:
                assert urlsplit(response.url).hostname in ('upload.wikimedia.org','thumb.wikimedia.org')
                raw = response.read(35_000_001)
                if len(raw)>35_000_000: raise ValueError('Source exceeds 35 MB')
            with Image.open(io.BytesIO(raw)) as source:
                im = ImageOps.exif_transpose(source).convert('RGB')
            if im.width<320 or im.height<170: raise ValueError('Source too small')
            input_size = im.size
            break
        except Exception as ex:
            error=ex
    else:
        raise error
    # Fit to exact dimensions; use a subject-preserving letterbox for deliberately tall subjects.
    if row.get('fit') == 'contain':
        im = ImageOps.pad(im,(640,360),method=Image.Resampling.LANCZOS,color='#222222')
    else:
        im = ImageOps.fit(im,(640,360),method=Image.Resampling.LANCZOS,centering=tuple(row.get('focus',[.5,.5])))
    best = None
    for quality in (82,78,74,70,66,62,56):
        buf=io.BytesIO(); im.save(buf,format='WEBP',quality=quality,method=5); best=buf.getvalue()
        if len(best) <= 120000: break
    if len(best)>160000: raise ValueError('Too large')
    return best, input_size, url


def main():
    approved=json.loads(Path(sys.argv[1]).read_text())
    ledger_path=ROOT/'data/tokyo-image-ledger.json'
    old=json.loads(ledger_path.read_text())['entries'] if ledger_path.exists() else {}
    from concurrent.futures import ThreadPoolExecutor
    places=json.loads((DIST/'tokyo-places.json').read_text())
    fallback=json.loads((ROOT/'data/editorial-images.json').read_text()); base={v['url']:v for v in fallback['images'].values()}
    def build(place):
        id=place['id']; picked=approved['selected'].get(id); pending=approved['pending'].get(id)
        if picked:
            assert pending is None
            url=f'assets/locations/{id}.webp'; file=DIST/url
            existing=old.get(id,{})
            record={k:v for k,v in picked.items() if k not in ['focus','fit','download_url']}
            if file.exists() and all(existing.get(k)==v for k,v in record.items()) and existing.get('crop')==picked.get('fit','cover') and existing.get('focus')==picked.get('focus',[.5,.5]):
                return id,existing
            try:
                data, (input_width,input_height), input_url = encode(picked)
                file.parent.mkdir(exist_ok=True)
                file.write_bytes(data)
                if input_width<640 or input_height<360:
                    record['risk'] += ' 使用 Commons 可取得的縮圖放大，細節較原圖柔和。'
                return id,dict(record,kind='real',url=url,bytes=len(data),width=640,height=360,input_width=input_width,input_height=input_height,input_url=input_url,downloaded_at=date.today().isoformat(),crop=picked.get('fit','cover'),focus=picked.get('focus',[.5,.5]),license_note='照片已裁切／縮放並轉為 WebP。')
            except (OSError, ValueError) as err:
                pending=f'已篩選候選，但下載或壓縮未完成：{err}'
                print(id,pending,flush=True)
        if not pending: raise ValueError(f'No screening decision for {id}')
        fallback_url=place['image']['url'] if place['image']['url'] in base else next(iter(base))
        rec=base[fallback_url]
        return id,dict(rec,kind='illustrative',license='Unsplash License（現有示意圖）',license_url=fallback['license_url'],license_note=fallback['license_note'],subject='既有主題示意照片，不指稱此地點',risk='只作示意，並非地點實景。舊素材原始尺寸與下載日未建立可驗證紀錄。',original_width=None,original_height=None,downloaded_at=None,bytes=(DIST/fallback_url).stat().st_size,width=640,height=360,pending_reason=pending)
    with ThreadPoolExecutor(max_workers=6) as pool: entries=dict(pool.map(build,places))
    ledger_path.write_text(json.dumps({'entries':entries},ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    from collections import Counter
    print(Counter(e['kind'] for e in entries.values()),flush=True)

if __name__=='__main__': main()
