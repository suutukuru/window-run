"""万博会場 PLATEAU CityGML から、ゲーム用の建物メッシュと高さマップを抽出する。
使い方: python3 -I scripts/expo/extract.py <udx ディレクトリ> <出力ディレクトリ>
出力（非公開・リポジトリに入れない）: features.json（建物ごとの三角形メッシュ, ローカル座標 m）
座標: 原点 = 大屋根リングの中心。x = 東, z = 南（three.js の右手系で y が上）。
"""
import sys, json, math, glob
from lxml import etree
import numpy as np
import mapbox_earcut as earcut

NS = {'gml': 'http://www.opengis.net/gml', 'bldg': 'http://www.opengis.net/citygml/building/2.0',
      'frn': 'http://www.opengis.net/citygml/cityfurniture/2.0', 'core': 'http://www.opengis.net/citygml/2.0'}
G = '{http://www.opengis.net/gml}'

def polys_under(el, lodtags):
    out = []
    for tag in lodtags:
        for geom in el.iter(tag):
            for pl in geom.iter(G + 'posList'):
                v = np.array(pl.text.split(), dtype=np.float64).reshape(-1, 3)
                if len(v) >= 4: out.append(v[:-1])
            if out: return out, tag
    return out, None

def tri(poly):
    # 平面ポリゴンを主軸平面に投影して earcut
    n = np.cross(poly[1] - poly[0], poly[2] - poly[0])
    for i in range(2, len(poly) - 1):
        n2 = np.cross(poly[i] - poly[0], poly[i + 1] - poly[0])
        if np.linalg.norm(n2) > np.linalg.norm(n): n = n2
    ax = int(np.argmax(np.abs(n)))
    keep = [k for k in range(3) if k != ax]
    p2 = poly[:, keep].astype(np.float64)
    try:
        idx = earcut.triangulate_float64(p2, np.array([len(p2)], dtype=np.uint32))
    except Exception:
        return []
    return idx.reshape(-1, 3)

def drop(el):
    # 読み終えた要素と、その祖先の前にある兄弟（cityObjectMember）を捨ててメモリと探索時間を抑える
    el.clear()
    node = el
    while node.getparent() is not None:
        while node.getprevious() is not None: del node.getparent()[0]
        node = node.getparent()

def main(udx, outdir):
    feats = []
    # 都市設備（大屋根リング）は巨大な Appearance を含み XML パーサだと遅いので、文字列走査で読む
    import re
    PL = re.compile(r'<gml:posList[^>]*>([^<]+)</gml:posList>')
    for f in sorted(glob.glob(udx + '/frn/*.gml')):
        with open(f, 'r', encoding='utf-8') as fp: text = fp.read()
        i = 0
        while True:
            a = text.find('<frn:CityFurniture', i)
            if a < 0: break
            b = text.find('</frn:CityFurniture>', a)
            head = text[a:a + 3000]
            if '<gml:name>大屋根リング</gml:name>' in head:
                polys = []
                for m in PL.finditer(text, a, b):
                    v = np.array(m.group(1).split(), dtype=np.float64).reshape(-1, 3)
                    if len(v) >= 4: polys.append(v[:-1])
                if polys: feats.append({'name': '大屋根リング', 'kind': 'ring', 'polys': polys})
            i = b + 1
        del text
        print(f, len(feats), file=sys.stderr)
    files = sorted(glob.glob(udx + '/bldg/*.gml'))
    for f in files:
        isb = '/bldg/' in f
        tag = '{%s}%s' % (NS['bldg'] if isb else NS['frn'], 'Building' if isb else 'CityFurniture')
        for _, el in etree.iterparse(f, events=('end',), tag=tag, huge_tree=True):
            name_el = el.find(G + 'name')
            name = name_el.text if name_el is not None else ''
            if isb:
                lods = ['{%s}lod2Solid' % NS['bldg'], '{%s}lod2MultiSurface' % NS['bldg'], '{%s}lod1Solid' % NS['bldg']]
                polys = []
                for t in lods:
                    for g in el.iter(t):
                        for pl in g.iter(G + 'posList'):
                            v = np.array(pl.text.split(), dtype=np.float64).reshape(-1, 3)
                            if len(v) >= 4: polys.append(v[:-1])
                    if polys and t.endswith('lod2Solid'): break
                kind = 'bldg'
            else:
                if name != '大屋根リング':
                    drop(el)
                    continue
                polys = []
                for pl in el.iter(G + 'posList'):
                    v = np.array(pl.text.split(), dtype=np.float64).reshape(-1, 3)
                    if len(v) >= 4: polys.append(v[:-1])
                kind = 'ring'
            if polys:
                feats.append({'name': name, 'kind': kind, 'polys': polys})
            drop(el)
        print(f, len(feats), file=sys.stderr)
    # 緯度経度 → ローカル m
    ring_pts = np.concatenate([np.concatenate(ft['polys']) for ft in feats if ft['kind'] == 'ring'])
    lat0, lon0 = ring_pts[:, 0].mean(), ring_pts[:, 1].mean()
    ground = np.percentile(np.concatenate([np.concatenate(ft['polys'])[:, 2] for ft in feats]), 2)
    kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
    def loc(v):
        return np.stack([(v[:, 1] - lon0) * kx, v[:, 2] - ground, -(v[:, 0] - lat0) * ky], axis=1)
    out = []
    for ft in feats:
        pos = []; 
        for poly in ft['polys']:
            p = loc(poly)
            if ft['kind'] == 'ring' and len(ft['polys']) > 4000:  # 異常に細かいものは間引かない（そのまま）
                pass
            for a, b, c in tri(p):
                pos.extend(p[a]); pos.extend(p[b]); pos.extend(p[c])
        if not pos: continue
        arr = np.array(pos).reshape(-1, 3)
        out.append({'name': ft['name'], 'kind': ft['kind'], 'tris': len(arr) // 3,
                    'min': arr.min(0).round(2).tolist(), 'max': arr.max(0).round(2).tolist(),
                    'pos': np.round(arr, 2).ravel().tolist()})
    meta = {'origin_latlon': [lat0, lon0], 'ground_ellipsoid_h': float(ground), 'count': len(out),
            'tris': sum(o['tris'] for o in out), 'source': '2025年大阪・関西万博 3D都市モデル（Project PLATEAU）国土交通省 / 非商用'}
    with open(outdir + '/features.json', 'w') as fp: json.dump({'meta': meta, 'features': out}, fp)
    print(json.dumps(meta, ensure_ascii=False), file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2])
