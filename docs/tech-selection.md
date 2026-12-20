# 技術選定（2026-12-20）

## 結論
- **プロトタイプ：Three.js + TypeScript + Vite（Web）**。要件 6-1（当面は iPhone のみで確認、クラウドで開発）に最も合う。
- 公開：Vite で静的ファイルを出力。現在は 1ファイルHTML（`npm run build:single`）を Claude のアーティファクトとして公開し、iPhone で開いて遊ぶ。Cloudflare Pages / GitHub Pages へも `dist/` をそのまま置ける（要アカウント設定）。
- 品質を上げる段階で、配布先とあわせて Unreal Engine / Unity への移行を再検討する（下表）。

## 比較
| 観点 | Three.js（採用） | Unity | Unreal Engine | Godot |
|---|---|---|---|---|
| 3D都市モデル | 3D Tiles / glTF を自前で読む。変換スクリプトが必要 | PLATEAU 公式SDKあり | PLATEAU 公式SDKあり | 公式SDKなし |
| 大量の建物 | InstancedMesh で1ドローコール化（実装済み） | 得意（GPU instancing） | 得意（Nanite はモバイル不可） | 中 |
| レール上の2Dアクション | 自前実装（実装済み・テスト可能） | 容易 | 容易 | 容易 |
| Blender 連携 | glTF | FBX/glTF | FBX/glTF | glTF（良好） |
| iPhone だけでの確認 | **URL を開くだけ** | ビルド配布が必要 | ビルド配布が必要 | Web 書き出し可（重め） |
| Web 配布 | ◎ | △（WebGL ビルド重い） | ×（ほぼ不可） | ○ |
| AI エージェントでの開発 | ◎（テキストのみ・ヘッドレスでテスト可） | △（エディタ依存） | ×（エディタ依存・重い） | ○ |
| 販売 | Web / PWA / Steam（Electron 等で包む） | 全プラットフォーム | PC・家庭用機 | 全般 |

## 移行への備え（要件 6-2 の実施状況）
- コースデータは JSON（`src/stages/*.json`）。コードに直接書かない ✅
- 操作感の数値は `src/config/feel.json` に集約 ✅
- ゲームロジックは `src/core/`（Three.js に依存しない）＋仕様書 `docs/game-logic.md` ✅
- 都市データの変換手順はスクリプト化予定（`docs/data-sources.md` 参照）⏳
- Blender モデルは glTF ＋ .blend で保存する方針（現在のキャラクターはコード上のプリミティブで構成）⏳
