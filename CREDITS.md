# 素材来源

| 素材 | 来源 | 授权 |
|---|---|---|
| 场景材质、家具与道具、街灯、细剑、战锤、提灯、夜空 HDR | [Poly Haven](https://polyhaven.com) | CC0 |
| 人体骨架、走跑动画、手与靴（Soldier.glb） | Mixamo（Adobe），经 [three.js 示例](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf) 取得 | 可用于游戏；按 Adobe 社区的说明，**不得作为独立素材再分发原始文件** |
| 角色服装、怪物、触手、建筑、彩窗、特效、音效与配乐 | 本项目代码生成 | — |

因此仓库里不包含 `soldier.glb`。首次运行时，`scripts/fetch-soldier.mjs` 会从 three.js 官方仓库下载原件，校验后压缩到 `public/assets/models/`。
