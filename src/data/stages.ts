import type { StageData, SceneData } from '../core/types';
import { PRIVATE_STAGES } from '@private-stages';
import s1 from '../stages/osaka-fukushima.json';
import s2 from '../stages/fukushima-noda.json';
import s3 from '../stages/noda-nishikujo.json';

/** 本編（環状線） */
export const STAGES: StageData[] = [s1, s2, s3] as unknown as StageData[];
/** 非公開ステージ（個人利用データ。非公開ビルドにのみ含まれる） */
export const EXTRA_STAGES: StageData[] = PRIVATE_STAGES.map(p => p.stage);
export const SCENES: Record<string, SceneData> = Object.fromEntries(PRIVATE_STAGES.map(p => [p.stage.id, p.scene]));
export const ALL_STAGES = [...STAGES, ...EXTRA_STAGES];
export const findStage = (id: string) => ALL_STAGES.find(s => s.id === id)!;
export const stageIndex = (id: string) => STAGES.findIndex(s => s.id === id);
export function stageTotals(st: StageData) {
  return { tickets: st.items.filter(i => i.type === 'ticket').length, stamps: st.items.filter(i => i.type === 'stamp').length };
}
