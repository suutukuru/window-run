// 公開ビルド用：非公開ステージなし（PRIVATE=1 のときは private/expo/index.ts に差し替わる）
import type { StageData, SceneData } from '../core/types';
export const PRIVATE_STAGES: { stage: StageData; scene: SceneData }[] = [];
export const PRIVATE_PLACES: { id: string; ja: string; kana: string; en: string }[] = [];
import type { AvatarDef } from '../render/avatar';
export const PRIVATE_AVATARS: AvatarDef[] = [];
