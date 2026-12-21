"""万博会場 PLATEAU CityGML から、ゲーム用の建物メッシュ（テクスチャ座標つき）を抽出する。
使い方: python3 -I scripts/expo/extract.py <udx ディレクトリ> <出力ディレクトリ>
出力（非公開・リポジトリに入れない）: features.json
  features[]: name, kind(bldg|ring), pos(三角形ごと 9 値), uv(三角形ごと 6 値), img(三角形ごとの画像番号, -1 = なし)
  images[]: udx からの相対パス
座標: 原点 = 大屋根リングの中心。x = 東, y = 地面からの高さ, z = 南。
"""
import sys, json, math, glob, re
from lxml import etree
import numpy as np
import mapbox_earcut as earcut

G = '{http://www.opengis.net/gml}'
BLDG = '{http://www.opengis.net/citygml/building/2.0}'
GID = G + 'id'
RE_TEX = re.compile(rb'<app:ParameterizedTexture>(.*?)</app:ParameterizedTexture>', re.S)
RE_IMG = re.compile(rb'<app:imageURI>([^<]+)</app:imageURI>')
RE_TC = re.compile(rb'<app:textureCoordinates ring="#([^"]+)">([^<]+)</app:textureCoordinates>')
RE_RING = re.compile(r'<gml:LinearRing(?: gml:id="([^"]+)")?>\s*<gml:posList[^>]*>([^<]+)</gml:posList>')

images, img_index = [], {}
uvmap = {}  # LinearRing id -> (画像番号, uv 配列)

def read_appearance(f, sub):
    with open(f, 'rb') as fp: data = fp.read()
    end = data.find(b'</app:appearanceMember>')
    head = data[:end] if end > 0 else data
    for m in RE_TEX.finditer(head):
        body = m.group(1)
        im = RE_IMG.search(body)
        if not im: continue
        path = sub + '/' + im.group(1).decode()
        if path not in img_index: img_index[path] = len(images); images.append(path)
        ii = img_index[path]
        for tc in RE_TC.finditer(body):
            uvmap[tc.group(1).decode()] = (ii, np.array(tc.group(2).split(), dtype=np.float64).reshape(-1, 2))
    del data, head

def drop(el):
    # 読み終えた要素と、その祖先の前にある兄弟を捨ててメモリと探索時間を抑える
    el.clear()
    node = el
    while node.getparent() is not None:
        while node.getprevious() is not None: del node.getparent()[0]
        node = node.getparent()

def tri(poly):
    # 平面ポリゴンを主軸平面に投影して earcut
    n = np.zeros(3)
    for i in range(1, len(poly) - 1):
        n += np.cross(poly[i] - poly[0], poly[i + 1] - poly[0])
    ax = int(np.argmax(np.abs(n)))
    keep = [k for k in range(3) if k != ax]
    p2 = poly[:, keep].astype(np.float64)
    try:
        idx = earcut.triangulate_float64(p2, np.array([len(p2)], dtype=np.uint32))
    except Exception:
        return []
    return idx.reshape(-1, 3)

def ring_entry(rid, text):
    v = np.array(text.split(), dtype=np.float64).reshape(-1, 3)
    if len(v) < 4: return None
    return (rid, v[:-1])

def main(udx, outdir):
    feats = []
    # 大屋根リング（都市設備）：文字列走査
    for f in sorted(glob.glob(udx + '/frn/*.gml')):
        read_appearance(f, 'frn')
        with open(f, 'r', encoding='utf-8') as fp: text = fp.read()
        i = 0
        while True:
            a = text.find('<frn:CityFurniture', i)
            if a < 0: break
            b = text.find('</frn:CityFurniture>', a)
            if '<gml:name>大屋根リング</gml:name>' in text[a:a + 3000]:
                polys = [e for e in (ring_entry(m.group(1) or '', m.group(2)) for m in RE_RING.finditer(text, a, b)) if e]
                if polys: feats.append({'name': '大屋根リング', 'kind': 'ring', 'polys': polys})
            i = b + 1
        del text
        print(f, len(feats), len(uvmap), file=sys.stderr)
    # 建物：XML パーサ
    for f in sorted(glob.glob(udx + '/bldg/*.gml')):
        read_appearance(f, 'bldg')
        for _, el in etree.iterparse(f, events=('end',), tag=BLDG + 'Building', huge_tree=True):
            name_el = el.find(G + 'name')
            name = name_el.text if name_el is not None else ''
            polys = []
            for t in ('lod2Solid', 'lod2MultiSurface', 'lod1Solid'):
                for g in el.iter(BLDG + t):
                    for pl in g.iter(G + 'posList'):
                        e = ring_entry(pl.getparent().get(GID) or '', pl.text)
                        if e: polys.append(e)
                if polys: break
            if polys: feats.append({'name': name, 'kind': 'bldg', 'polys': polys})
            drop(el)
        print(f, len(feats), len(uvmap), file=sys.stderr)
    # 緯度経度 → ローカル m
    ring_pts = np.concatenate([p for ft in feats if ft['kind'] == 'ring' for _, p in ft['polys']])
    lat0, lon0 = ring_pts[:, 0].mean(), ring_pts[:, 1].mean()
    ground = np.percentile(np.concatenate([p[:, 2] for ft in feats for _, p in ft['polys']]), 2)
    kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
    def loc(v):
        return np.stack([(v[:, 1] - lon0) * kx, v[:, 2] - ground, -(v[:, 0] - lat0) * ky], axis=1)
    out = []; textured = 0; total = 0
    for ft in feats:
        pos, uv, img = [], [], []
        for rid, poly in ft['polys']:
            p = loc(poly)
            tex = uvmap.get(rid)
            if tex is not None and len(tex[1]) < len(p): tex = None
            for a, b, c in tri(p):
                pos.extend(p[a]); pos.extend(p[b]); pos.extend(p[c])
                if tex is not None:
                    t = tex[1]; uv.extend(t[a]); uv.extend(t[b]); uv.extend(t[c]); img.append(tex[0]); textured += 1
                else:
                    uv.extend((0, 0, 0, 0, 0, 0)); img.append(-1)
                total += 1
        if not pos: continue
        arr = np.array(pos).reshape(-1, 3)
        out.append({'name': ft['name'], 'kind': ft['kind'], 'tris': len(arr) // 3,
                    'min': arr.min(0).round(2).tolist(), 'max': arr.max(0).round(2).tolist(),
                    'pos': np.round(arr, 2).ravel().tolist(), 'uv': np.round(np.array(uv), 5).tolist(), 'img': img})
    meta = {'origin_latlon': [lat0, lon0], 'ground_ellipsoid_h': float(ground), 'count': len(out),
            'tris': total, 'textured': textured, 'images': len(images),
            'source': '2025年大阪・関西万博 3D都市モデル（Project PLATEAU）国土交通省 / 非商用'}
    with open(outdir + '/features.json', 'w') as fp: json.dump({'meta': meta, 'images': images, 'features': out}, fp)
    print(json.dumps(meta, ensure_ascii=False), file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
