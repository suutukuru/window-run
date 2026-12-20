import type { StageData } from '../core/types';
import s1 from '../stages/osaka-fukushima.json';
import s2 from '../stages/fukushima-noda.json';
import s3 from '../stages/noda-nishikujo.json';

export const STAGES: StageData[] = [s1, s2, s3] as unknown as StageData[];
export const stageIndex = (id: string) => STAGES.findIndex(s => s.id === id);
export function stageTotals(st: StageData) {
  return { tickets: st.items.filter(i => i.type === 'ticket').length, stamps: st.items.filter(i => i.type === 'stamp').length };
}
