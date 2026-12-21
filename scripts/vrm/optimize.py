"""VRM（glb）のテクスチャを縮小して軽くする。ジオメトリ・ボーン・表情・揺れものはそのまま。
使い方: python3 -I scripts/vrm/optimize.py 入力.vrm 出力.vrm [最大辺=512]
サムネイル画像は 128px にする。
"""
import sys, json, struct, io
from PIL import Image

def main(src, dst, maxside=512):
    f = open(src, 'rb').read()
    clen = struct.unpack('<I', f[12:16])[0]
    j = json.loads(f[20:20 + clen])
    b0 = 20 + clen
    blen = struct.unpack('<I', f[b0:b0 + 4])[0]
    binc = f[b0 + 8:b0 + 8 + blen]
    img_views = {im['bufferView']: (k, im) for k, im in enumerate(j.get('images', [])) if 'bufferView' in im}
    thumb = None
    meta = j.get('extensions', {}).get('VRM', {}).get('meta', {})
    if 'texture' in meta: thumb = j['textures'][meta['texture']]['source']
    out = bytearray(); before = after = 0
    for i, bv in enumerate(j['bufferViews']):
        data = binc[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        if i in img_views:
            k, im = img_views[i]
            before += len(data)
            img = Image.open(io.BytesIO(data))
            lim = 128 if k == thumb else maxside
            if max(img.size) > lim:
                s = lim / max(img.size)
                img = img.resize((max(1, round(img.size[0] * s)), max(1, round(img.size[1] * s))), Image.LANCZOS)
                buf = io.BytesIO(); img.save(buf, 'PNG', optimize=True); data = buf.getvalue()
                im['mimeType'] = 'image/png'
            after += len(data)
        while len(out) % 4: out.append(0)
        bv['byteOffset'] = len(out); bv['byteLength'] = len(data)
        out += data
    while len(out) % 4: out.append(0)
    j['buffers'][0]['byteLength'] = len(out)
    js = json.dumps(j, ensure_ascii=False, separators=(',', ':')).encode()
    while len(js) % 4: js += b' '
    total = 12 + 8 + len(js) + 8 + len(out)
    with open(dst, 'wb') as o:
        o.write(struct.pack('<III', 0x46546C67, 2, total))
        o.write(struct.pack('<II', len(js), 0x4E4F534A)); o.write(js)
        o.write(struct.pack('<II', len(out), 0x004E4942)); o.write(out)
    print(dst, 'images', before, '->', after, 'file', total, file=sys.stderr)

if __name__ == '__main__':
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 512)
