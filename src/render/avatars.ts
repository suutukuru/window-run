// 選べるキャラクターの一覧と生成。VRM のキャラは非公開ビルド（@private-stages）だけが持つ
import { Character } from './character';
import type { Avatar, AvatarDef } from './avatar';
import { PRIVATE_AVATARS } from '@private-stages';

export const AVATARS: AvatarDef[] = [{ id: 'hakobi', ja: 'ハコビ', en: 'Hakobi' }, ...PRIVATE_AVATARS];
const bufCache = new Map<string, Promise<ArrayBuffer>>();

export async function makeAvatar(id: string, scale: number): Promise<Avatar> {
  const d = AVATARS.find(a => a.id === id);
  if (!d || !d.url || !d.loader) return new Character(undefined, scale);
  let p = bufCache.get(d.url);
  if (!p) {
    p = fetch(d.url).then(r => { if (!r.ok) throw new Error('VRM ' + r.status); return r.arrayBuffer(); });
    bufCache.set(d.url, p);
    p.catch(() => bufCache.delete(d.url!));
  }
  const [buf, mod] = await Promise.all([p, d.loader()]);
  return mod.createVrmAvatar(buf, scale);
}
