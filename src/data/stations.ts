import { PRIVATE_PLACES } from '@private-stages';
// 環状線の駅（外回り順）。駅名は実在のもの（3-4 参照）。路線名・社名は製品では使わない。
export interface Station { id: string; ja: string; kana: string; en: string }
export const LOOP_STATIONS: Station[] = [
  { id: 'osaka', ja: '大阪', kana: 'おおさか', en: 'Osaka' },
  { id: 'fukushima', ja: '福島', kana: 'ふくしま', en: 'Fukushima' },
  { id: 'noda', ja: '野田', kana: 'のだ', en: 'Noda' },
  { id: 'nishikujo', ja: '西九条', kana: 'にしくじょう', en: 'Nishikujo' },
  { id: 'bentencho', ja: '弁天町', kana: 'べんてんちょう', en: 'Bentencho' },
  { id: 'taisho', ja: '大正', kana: 'たいしょう', en: 'Taisho' },
  { id: 'ashiharabashi', ja: '芦原橋', kana: 'あしはらばし', en: 'Ashiharabashi' },
  { id: 'imamiya', ja: '今宮', kana: 'いまみや', en: 'Imamiya' },
  { id: 'shin-imamiya', ja: '新今宮', kana: 'しんいまみや', en: 'Shin-Imamiya' },
  { id: 'tennoji', ja: '天王寺', kana: 'てんのうじ', en: 'Tennoji' },
  { id: 'teradacho', ja: '寺田町', kana: 'てらだちょう', en: 'Teradacho' },
  { id: 'momodani', ja: '桃谷', kana: 'ももだに', en: 'Momodani' },
  { id: 'tsuruhashi', ja: '鶴橋', kana: 'つるはし', en: 'Tsuruhashi' },
  { id: 'tamatsukuri', ja: '玉造', kana: 'たまつくり', en: 'Tamatsukuri' },
  { id: 'morinomiya', ja: '森ノ宮', kana: 'もりのみや', en: 'Morinomiya' },
  { id: 'osakajokoen', ja: '大阪城公園', kana: 'おおさかじょうこうえん', en: 'Osakajokoen' },
  { id: 'kyobashi', ja: '京橋', kana: 'きょうばし', en: 'Kyobashi' },
  { id: 'sakuranomiya', ja: '桜ノ宮', kana: 'さくらのみや', en: 'Sakuranomiya' },
  { id: 'temma', ja: '天満', kana: 'てんま', en: 'Temma' },
];
/** 環状線以外の地点（非公開ステージ用。公開ビルドでは空） */
export const EXTRA_PLACES: Station[] = PRIVATE_PLACES;
export const stationById = (id: string) => LOOP_STATIONS.find(s => s.id === id) ?? EXTRA_PLACES.find(s => s.id === id)!;
export function neighbor(id: string, d: number) {
  const i = LOOP_STATIONS.findIndex(s => s.id === id);
  if (i < 0) return stationById(id);
  return LOOP_STATIONS[(i + d + LOOP_STATIONS.length) % LOOP_STATIONS.length];
}
