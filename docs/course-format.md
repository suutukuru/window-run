# コースデータ形式（`src/stages/<id>.json`）

`scripts/gen-course.ts` が生成し、手で編集してもよい。型定義：`src/core/types.ts`。

| キー | 内容 |
|---|---|
| `id`, `from`, `to` | 区間ID、発着駅ID（`src/data/stations.ts`） |
| `side` | 車窓の左右（現状 `left` のみ。右側コースを同じ形式で追加できる） |
| `length` | 駅間距離（m） |
| `timeOfDay` | `morning` / `day` / `sunset` / `night` |
| `train` | `vmax`, `accel`, `decel` |
| `rail` | 奥行きの制御点 `[x, z]`。間は smoothstep で補間 |
| `platforms[]` | 足場 `{type, x0, x1, y, solid, bottom?, move?, style?}` |
| `buildings[]` | コース沿いの建物 `{x0, x1, z0, z1, h, style, occlude, kind, plain}` |
| `items[]` | `{type: "ticket" | "stamp", x, y}` |
| `hidden[]` | 隠れる区間 `{x0, x1}` |
| `markers[]` | 出口などの目印 |
| `checkpoints[]` | 中間地点の x（アシスト設定時のみ使用） |
| `signs[]` | 飾りの看板（架空の店名） |
| `branches[]` | 分岐（将来用、未使用） |
| `skyline` | 遠景の高層ビル群の位置と高さ |

背景の街（コース外の建物）は `seed` から実行時に生成する。PLATEAU 取り込み後は、背景と `buildings` を変換データに置き換え、`platforms` をその建物の屋上・足場から作る想定。
