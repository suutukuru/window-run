"""mesh-raw.json の三角形が使う PLATEAU テクスチャだけを縮小してアトラス（2048px の JPEG 数枚）に詰め、
ゲーム用の scene.json を書き出す。
使い方: python3 -I scripts/expo/atlas.py <udx ディレクトリ> <private/expo ディレクトリ>
"""
import sys, json, math, base64, os
import numpy as np
from PIL import Image

PAGE = 2048
PAD = 4

def main(udx, d):
    raw = json.load(open(d + '/mesh-raw.json'))
    pos = np.array(raw['pos'], dtype=np.float32).reshape(-1, 9)
    uv = np.array(raw['uv'], dtype=np.float64).reshape(-1, 6)
    img = np.array(raw['img'], dtype=np.int32)
    col = np.array(raw['col'], dtype=np.float32).reshape(-1, 3)
    ring = raw.get('ring', [0] * len(raw['img']))
    n = len(img)
    # 画像ごとに「どれだけの面積を覆い、どれだけ近いか」→ 必要な解像度
    a = pos[:, 3:6] - pos[:, 0:3]; b = pos[:, 6:9] - pos[:, 0:3]
    area = 0.5 * np.linalg.norm(np.cross(a, b), axis=1)
    dist = np.array(raw['far'], dtype=np.float32)
    used = sorted(set(img[img >= 0].tolist()))
    want = {}
    for ii in used:
        m = img == ii
        # UV 上で実際に使っている範囲（画像自体がアトラスなので、その部分だけ切り出す）
        u = uv[m][:, 0::2].ravel(); v = uv[m][:, 1::2].ravel()
        u0, u1 = np.clip(u.min(), 0, 1), np.clip(u.max(), 0, 1); v0, v1 = np.clip(v.min(), 0, 1), np.clip(v.max(), 0, 1)
        A = float(area[m].sum()); near = float(dist[m].min())
        dens = 28 if near < 40 else 12 if near < 120 else 5   # 1m あたりの画素数
        side = math.sqrt(max(A, 1)) * dens
        want[ii] = (side, (u0, u1, v0, v1))
    # 全体がページ数の上限に収まるよう倍率を調整
    MAXPAGES = 8
    scale = 1.0
    while True:
        rects = {}
        for ii, (side, (u0, u1, v0, v1)) in want.items():
            im = Image.open(udx + '/' + raw['images'][ii])
            W, H = im.size
            cw, ch = max(1, (u1 - u0) * W), max(1, (v1 - v0) * H)
            k = min(1.0, side * scale / max(cw, ch))
            w = int(min(1024, max(8, round(cw * k)))); h = int(min(1024, max(8, round(ch * k))))
            rects[ii] = (w, h)
        # シェルフ詰め
        order = sorted(rects, key=lambda i: -rects[i][1])
        place = {}; page = 0; x = y = 0; rowh = 0
        for ii in order:
            w, h = rects[ii]
            if x + w + PAD > PAGE: x = 0; y += rowh + PAD; rowh = 0
            if y + h + PAD > PAGE: page += 1; x = y = 0; rowh = 0
            place[ii] = (page, x, y, w, h); x += w + PAD; rowh = max(rowh, h)
        if page + 1 <= MAXPAGES: break
        scale *= 0.85
    pages = page + 1
    print('images', len(used), 'pages', pages, 'scale', round(scale, 3), file=sys.stderr)
    canv = [Image.new('RGB', (PAGE, PAGE), (128, 128, 128)) for _ in range(pages)]
    for ii, (pg, x, y, w, h) in place.items():
        u0, u1, v0, v1 = want[ii][1]
        im = Image.open(udx + '/' + raw['images'][ii]).convert('RGB')
        W, H = im.size
        # CityGML の v は下が 0。画像の行は上が 0
        box = (int(u0 * W), int((1 - v1) * H), max(int(u0 * W) + 1, math.ceil(u1 * W)), max(int((1 - v1) * H) + 1, math.ceil((1 - v0) * H)))
        crop = im.crop(box).resize((w, h), Image.LANCZOS)
        canv[pg].paste(crop, (x, y))
        place[ii] = (pg, x, y, w, h, box, W, H)
    os.makedirs(d + '/tex', exist_ok=True)
    for f in os.listdir(d + '/tex'): os.remove(d + '/tex/' + f)
    tot = 0
    for k, c in enumerate(canv):
        fn = d + f'/tex/p{k}.jpg'; c.save(fn, quality=80, optimize=True); tot += os.path.getsize(fn)
    print('atlas MB', round(tot / 1e6, 2), file=sys.stderr)
    # UV をアトラス座標に（flipY=false で読み込む前提：v はページ上端が 0）
    groups = {}
    for t in range(n):
        ii = int(img[t])
        key = place[ii][0] if ii >= 0 else (-2 if ring[t] else -1)
        g = groups.setdefault(key, {'pos': [], 'uv': [], 'col': []})
        g['pos'].append(pos[t])
        if ii >= 0:
            pg, x, y, w, h, box, W, H = place[ii]
            bx0, by0, bx1, by1 = box
            q = []
            for k in range(3):
                u = min(max(uv[t, 2 * k], 0), 1); v = min(max(uv[t, 2 * k + 1], 0), 1)
                px = (u * W - bx0) / max(1, bx1 - bx0); py = ((1 - v) * H - by0) / max(1, by1 - by0)
                px = min(max(px, 0.5 / w), 1 - 0.5 / w); py = min(max(py, 0.5 / h), 1 - 0.5 / h)
                q += [(x + px * w) / PAGE, (y + py * h) / PAGE]
            g['uv'].append(q)
        else:
            g['col'].append(col[t])
    out = {'scale': 0.05, 'pages': pages, 'groups': []}
    for key, g in sorted(groups.items()):
        P = np.clip(np.round(np.array(g['pos']).ravel() * 20), -32768, 32767).astype('<i2')
        e = {'page': key, 'pos': base64.b64encode(P.tobytes()).decode()}
        if key >= 0:
            U = np.clip(np.round(np.array(g['uv']).ravel() * 65535), 0, 65535).astype('<u2')
            e['uv'] = base64.b64encode(U.tobytes()).decode()
        else:
            C = np.clip(np.round(np.array(g['col']).ravel() * 255), 0, 255).astype(np.uint8)
            e['triColor'] = base64.b64encode(C.tobytes()).decode()
        out['groups'].append(e)
    json.dump(out, open(d + '/scene.json', 'w'))
    print('scene MB', round(os.path.getsize(d + '/scene.json') / 1e6, 2), file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
