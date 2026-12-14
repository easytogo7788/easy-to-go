"""Build the private Easy to Go v0.1 demo from the local dist snapshot."""
import hashlib
import json
from pathlib import Path
import shutil
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
OUT = ROOT / 'deliverables'
NAME = 'Easy-to-Go-東京自由行-Demo-v0.1'

README = '''# Easy to Go｜東京自由行 Demo v0.1

1. 先將 ZIP **完整解壓縮**。請保留 `index.html` 與旁邊的檔案及 `assets` 資料夾，不要只搬走 HTML。
2. 雙擊 `index.html`，或用 Chrome、Edge、Firefox、Safari 開啟。**不用啟動伺服器、不用安裝 Node，也不用登入。**
3. 設定日期、選規劃日、用標籤挑地點，再從底部「我的行程」查看和調整。

- **隱私：** 行程、航班和住宿資料只儲存在本機瀏覽器，不會自動上傳或同步。無帳號、無共編。若瀏覽器禁止本機檔案儲存，頁面仍可用，但關閉或重新整理可能遺失變更；無痕模式、搬動資料夾或換瀏覽器也可能讀不到舊資料。
- **離線範圍：** 地點、圖片與行程功能可離線使用。Google Maps 和其他外部連結需連網；點開路線時，連結中的起訖點會交給 Google Maps。本站沒有即時交通、估算不含交通與候位。
- 卡片照片為「示意圖」，不是每個地點的實景；來源與授權可在卡片內查閱。
'''


def sha256(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def replace_once(text, old, new):
    if text.count(old) != 1:
        raise ValueError(f'Unexpected dist template: {old!r}')
    return text.replace(old, new, 1)


def main():
    before = {f: sha256(f) for f in DIST.rglob('*') if f.is_file()}
    public, archive = [json.loads((DIST / file).read_text(encoding='utf-8'))
                       for file in ('tokyo-places.json', 'tokyo-archived-places.json')]
    if len(public) != 80 or not all(p['public_pick'] is True for p in public):
        raise ValueError('Expected the approved 80-place public catalog')
    if not archive or any(p['public_pick'] is not False for p in archive):
        raise ValueError('Expected an archive of retired places')
    if len({p['id'] for p in public + archive}) != len(public) + len(archive):
        raise ValueError('Public and archived IDs must not overlap')
    data_scripts = '\n'.join(
        f'<script type="application/json" id="{key}">\n'
        + json.dumps(records, ensure_ascii=False, separators=(',', ':')).replace('<', '\\u003c')
        + '\n</script>'
        for key, records in [('places-public', public), ('places-archived', archive)]
    )
    html = (DIST / 'index.html').read_text(encoding='utf-8')
    html = replace_once(html, 'src="app.js"', 'src="app-offline.js"')
    html = replace_once(html, '</body>', data_scripts + '\n</body>')
    app = (DIST / 'app.js').read_text(encoding='utf-8')
    begin = '    const readCatalog = async file => {'
    end = '    places = publicCatalog;'
    left, original = app.split(begin)
    _, right = original.split(end)
    app = left + """    const readCatalog = id => JSON.parse(document.getElementById(id).textContent);
    const publicCatalog = readCatalog('places-public');
    const archived = readCatalog('places-archived');
""" + end + right
    app = replace_once(app, '請使用靜態 HTTP 伺服器開啟此網站，再重新整理。', '請重新完整解壓縮，再開啟包內 index.html。')
    if 'fetch(' in app:
        raise ValueError('Offline script must not fetch')

    OUT.mkdir(exist_ok=True)
    target = OUT / NAME
    zip_target = OUT / f'{NAME}.zip'
    if target.exists() or zip_target.exists():
        raise FileExistsError('Move the previous demo folder and ZIP aside before rebuilding')
    with tempfile.TemporaryDirectory(prefix='build-demo-', dir=OUT) as staging:
        tmp = Path(staging)
        bundle = tmp / NAME
        bundle.mkdir()
        for file in ('style.css', 'mobile.css', 'trip-utils.js'):
            shutil.copyfile(DIST / file, bundle / file)
        for asset in sorted({p['image']['url'] for p in public + archive}):
            rel = Path(asset)
            if rel.parts != ('assets', rel.name) or rel.suffix != '.webp':
                raise ValueError(f'Unexpected image asset: {asset}')
            (bundle / rel.parent).mkdir(exist_ok=True)
            shutil.copyfile(DIST / rel, bundle / rel)
        for file, content in [('index.html', html), ('app-offline.js', app), ('README-先看这里.md', README)]:
            (bundle / file).write_text(content, encoding='utf-8')
        zip_path = tmp / zip_target.name
        files = sorted(f for f in bundle.rglob('*') if f.is_file())
        with zipfile.ZipFile(zip_path, 'w', compression=zipfile.ZIP_DEFLATED) as z:
            for file in files:
                z.write(file, file.relative_to(tmp))
        with zipfile.ZipFile(zip_path) as z:
            assert z.testzip() is None
            assert set(z.namelist()) == {p.relative_to(tmp).as_posix() for p in files}
            for p in files:
                assert z.read(p.relative_to(tmp).as_posix()) == p.read_bytes()
        assert before == {f: sha256(f) for f in DIST.rglob('*') if f.is_file()}
        bundle.rename(target)
        zip_path.rename(zip_target)
    print(f'{len(public)} public + {len(archive)} archived; {len(files)} files; dist unchanged')
    print(zip_target)


if __name__ == '__main__':
    main()
