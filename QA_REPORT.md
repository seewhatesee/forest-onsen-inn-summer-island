# 《森林温泉旅馆 · 夏日海岛篇》独立挑剔评审报告

> 评审方式：真实以 `file://` 在 Chrome（1600×900，软件 WebGL）运行 `?debug=1` 与普通模式；逐张对照 `CONCEPT_REVIEW.md` 与 5 张概念图；执行 `/tmp/qa/visual.js`、`/tmp/qa/play.js` 及自写脚本 `/tmp/qa/audit.js`、`/tmp/qa/verify_p0.js`、`/tmp/qa/verify_p0b.js`、`/tmp/qa/verify_render.js`、`/tmp/qa/perf2.js`。所有临时脚本与截图均在 `/tmp/qa/`，未改动项目任何源码。
> 重要说明：`visual.js` 等脚本通过 `FSI._world.renderer.render(...)` 手工强制刷新才得到 `/tmp/qa/seg_*.png`。**实机根本不会刷新 3D 画面**（见 P0-1），因此本文的视觉保真对比是以「强制渲染后的最好情况」来评判的；真实玩家看到的是一张空岛静帧。

## 总体评分与一句话毒舌总结

| 维度 | 得分 | 结论 |
| --- | --- | --- |
| 视觉保真 | **3.5 / 10** | 建模资产有诚意，但镜头、构图、货架形态、三时段氛围全线跑偏；实机甚至只显示空岛首帧 |
| 玩法完整 | **3 / 10** | 机制骨架几乎写全，但 UI↔game 数据契约大面积错位，2 件订单可误判、第 2 位客人托盘永远"已满"、逐件复述和 45 分钟倒计时均失效 |
| 儿童友好 | **5 / 10** | 零惩罚红线守得干净、音效温柔，但错误判定会无辜累计 3 次、英文订单不可见、物品辨识度低 |
| 工程质量 | **2.5 / 10** | 0 console error / 离线可用是唯一亮点；无渲染循环、Proxy 关键词兜底掩盖契约错误、861–1066 draw calls |

**一句话毒舌总结**：这是一个把 5 张精美概念图做成「静态空岛 + 一堆对不上口径的 HTML 卡片」的半成品——资产比架构用心，契约比儿童更脆弱，最致命的是它压根没把画面画出来。

---

## P0 · 阻断 / 必须修

### P0-1 3D 画布只渲染一次，实机全程是冻结的空岛静帧
- **现象**：正常打开游戏后，3D 画面永远停在 `FSI.World.create()` 完成的那一帧：货架无物品、座位无客人、庭院无漫步动物、时段不变、所有动画静止；只有 HTML UI 在变。
- **证据**：`src/scene.js:1807` 是全项目唯一一次 `renderer.render(scene, camera)`，发生在 `create()` 内；`src/game.js:1220-1226` 的 `frame()` 只调用 `world.update(dt, ...)` 和 `tick(dt)`，从不调用 render。复现：打开 `index.html?debug=1`，等 2s 后执行 `FSI.game.forceSegment('dusk')` 再等 4s，截图 `/tmp/qa/no_forced_render_dusk.png`：HUD 已写「黄昏」，客人已清空，画面却是明亮的午后空岛、空货架、空圆凳；而手工 `renderer.render()` 后的 `/tmp/qa/seg_dusk.png` 才有内容与黄昏光色。
- **影响**：**完全不可玩**。客人、道具、托盘、高亮、昼夜、蒸汽、海浪全部不可见；此前所有"截图好看"都是测试脚本手工替它渲染出来的假象。
- **修复建议**：在 `game.js frame()` 中 `safeCall(world,'update',...)` 之后调用 `world.renderer.render(world.scene, world.camera)`（或把 render 放进 `world.update` 末尾），并在 `boot()` 末尾（填座、货架、漫步动物就绪后）立即渲染首帧。补一条自动化断言：连续两帧像素哈希应随动画变化。

### P0-2 UI 与 game 的 `setTray` 契约错位，托盘容量与"可递送"判定崩溃
- **现象**：
  1. 当前客人为座位 0 时，UI 把订单件数当槽位数，但 `ready` 用的是**稀疏数组长度**而非已填件数：只放 1/2 件就显示「已满 · 可以递送啦」并允许递送，直接记 1 次错误递送，连点 3 次客人落寞离开。
  2. 当前客人为座位 1 时，`activeIndex=1` 被当成 `maxSlots=1`：永远只显示 1 个槽位、永远「已满 · 可以递送啦」、空托盘也能点递送。
- **证据**：`src/game.js:1041` 传 `UI.setTray(trayPayload(), activeIndex)`；`src/ui.js:333-367` 签名是 `setTray(ids, maxSlots, locked)`，`slots = Math.max(1, Number(maxSlots) || list.length || 3)`，`ready = list.length >= slots && list.length > 0`。`audit.js A_init` → `slots:3, status:"0/3 件"`；`audit.js D_seat1_ui` → `activeIndex:1, order:["towel","bathbucket"], slots:1, status:"已满 · 可以递送啦", deliverDisabled:false`；`verify_p0b.js ONE_ITEM_CLICKED` → `tray:["towel",null], filledSlots:1, status:"已满 · 可以递送啦", deliverDisabled:false`；随后点递送 `wrongAttempts:1`。
- **影响**：直接摧毁 G2「托盘容量与订单件数一一对应」与 G9「3 次未改正才离开」——孩子放对 1 件就被无辜判错 3 次，客人含泪走人，且双座位中第 2 位客人完全无法正常服务。
- **修复建议**：删除参数歧义，`game.js` 传完整对象 `{slots, ids/items, filled, canDeliver, highlightSlot, hintSlot}`；`ui.js setTray(payload)` 使用 `payload.capacity` 渲染槽位、`payload.filled` 显示进度、`payload.canDeliver` 控制按钮，禁止用 `Array.length` 推断填充数。补测 2/3/4 件 × 双座位 × 0/1/满托盘共 24 组组合。

### P0-3 订单英文句子永远不显示；两位客人的 TTS 相互打断
- **现象**：左下订单卡恒定显示占位文字 `Hello! Listen carefully~`，真实英文订单从不出现；开局两位客人同时播报，后生成的客人调用 `speechSynthesis.cancel()` 掐掉前一位，导致「选中客人 0、听到的却是客人 1 的订单」。
- **证据**：`src/game.js:986-1018` 的 `ordersPayload()` 提供 `en/phrase/text`，而 `src/ui.js:330` 只读 `active.orderText`（永远为 undefined）；`src/game.js:505-530` 的 `spawnGuest()` 对两个座位连续 `speakGuarded(seat.phrase)`，`src/audio.js:186` 每次 `speechSynthesis.cancel()`。`audit.js A_init` → `orderText:"Hello! Listen carefully~"`，`spoken` 中同时出现两句不同订单，而 `activeIndex:0`。
- **影响**：听力输入型产品却看不到句子，家长无法通过文字辅助理解；开局语音与当前服务对象错配，直接误导低龄儿童。违反 G4 / CONCEPT_REVIEW「客人语音与逐件复述为英语，提示为中文释义+图标高亮」。
- **修复建议**：`ui.js:330` 改为 `active.orderText || active.phrase || active.en || 'Hello! Listen carefully~'`；`fillSeats()` 生成双客人时仅对 `activeIndex` 的客人播报，另一位的订单静默待命，切座 `selectSeat()` 时再播报。

### P0-4 「逐件复述」按钮播放整句；且递送前没有逐件高亮复述
- **现象**：点击「逐件复述 / Say each」，听到的仍是完整订单句，且无逐件高亮朗读序列；`spellOut()` 只在错误递送后才触发。
- **证据**：`src/ui.js:215` `call('onRepeatEach')`；`src/game.js:1095-1106` Proxy 关键词兜底先命中 `repeat` → `replayOrder()`。点击后 `audit.js C_spellout_button` 仅录到 `["Hello! I'd like a bath bucket and a towel, please."]`。
- **影响**：G2/G4 明确要求「点递送前逐件高亮英文复述」，当前完全缺位，孩子失去把整句拆成单个词的核心听力脚手架。
- **修复建议**：在 `callbacks` 显式注册 `onRepeatEach: spellOut`（以及 `onSpellOut: spellOut`），杜绝 Proxy 模糊匹配；在满托盘点击递送时先执行 `spellOut()`（伴随 3D 物品弹跳高亮 + 中文字卡/图标），复述完成再判定递送，或至少在成功/错误反馈前同步高亮逐件。

### P0-5 黄昏后 45 分钟强制休息的倒计时永久冻结在 45:00
- **现象**：进入夜晚休息后，大时钟始终显示 `45:00`，等待 3.5 秒不变，刷新页面仍是 `45:00`，直到 45 分钟真实到期后直接跳到次日清晨。
- **证据**：`src/game.js:927` 调用 `UI.showNightRest(restPayload(), restSecondsLeft())`，payload 字段是 `secondsRemaining`/`remainingSeconds`；`src/ui.js:490` 读 `data.remainingSec`（undefined）→ 回退 `(config().restMinutes||45)*60` 并在 `showNightRest` 内用 `Date.now() + sec*1000` 重置 `restEndAt`；game 的 250ms 轮询（`src/game.js:899-915`）因 UI 未暴露 `setRestCountdown`/`updateNightRest`，每 250ms 重调 `showNightRest`，不断重置 UI 计时器。`audit.js G_rest_clock` → `t0:"45:00", t1:"45:00", t2:"45:00"`。
- **影响**：家长/孩子看不到真实剩余时间，以为卡死；虽然 `state.restEndsAt` 的绝对时间戳持久化是对的（重启不重置这条通过），显示层完全失真。
- **修复建议**：`ui.js showNightRest` 统一读 `data.secondsRemaining || data.remainingSeconds`，且只以 `data.restEndsAt` 绝对时间戳计算 `left = ceil((restEndsAt - Date.now())/1000)`，不重复创建 interval；`game.js` 直接调用 `UI.setRestCountdown(payload)`（在 ui.js 中实现）。

### P0-6 Toast 双语与成功/贴纸视觉反馈全部失效
- **现象**：所有提示都被塞进「英文行」，中文行为空；成功递送与贴纸解锁没有专属配色，`data-kind` 恒为 `gentle`。
- **证据**：`src/game.js:484, 765, 791-794, 829-832` 以 `showToast('Wonderful! 送好啦，金币 +1 🌊', {tone:'success',...})` 调用；`src/ui.js:369-393` 只接受 `(data)` 且只读 `data.en / data.zh / data.kind`。`audit.js F_toast_deliver` → `toastEn:"Wonderful! 送好啦，金币 +1 🌊", toastZh:"", toastKind:"gentle"`。
- **影响**：中英双行排版与「成功/温柔」视觉层级设计完全没生效，玩家看到的是单行混杂文本；贴纸解锁没有金色高亮反馈。
- **修复建议**：`game.js` 统一传 `{en, zh, kind, icon}`，`ui.js` 支持 `tone→kind` 映射并渲染 `success/sticker` 样式（或兼容旧字符串调用拆分成 en/zh）。

---

## P1 · 明显影响体验

### P1-1 概念图保真度全面失守（逐项对比 01/03/04/02/05）
以强制渲染后的 `/tmp/qa/seg_afternoon.png`、`seg_morning.png`、`seg_dusk.png` 对比 `concepts/preview/01_hero_afternoon.jpg`、`03_morning.jpg`、`04_dusk.jpg`，放大裁切 `/tmp/qa/crop_shelf_counter.png`、`crop_items.png`、`crop_onsen_pier.png`：

| 维度 | 概念图基准 | 实机表现与偏差 |
| --- | --- | --- |
| 构图/镜头 | 完整圆润小岛浮在碧海中，四周可见白浪花环、大片天空与云、右侧完整木栈道码头与远处白帆船、前景青苔踏石 | `config.js:11-17` 相机 `[9.4,6.7,11.5]` + fov 34 + target `[-0.2,1.45,0.75]` 太近且方位偏右：岛被裁满画面，海面只剩顶部一条青色带，**白浪花环、码头末端、帆船、空中海鸥、云朵、前景踏石全部在画外**（seg_afternoon.png） |
| 建筑比例与朝向 | 旅馆在左，正面木廊、浅蓝贝壳暖帘、障子门与灰蓝瓦顶清晰朝向镜头，屋顶薄苔，右侧小窗 | 相机从 +x 侧拍，看到的是旅馆**一大片空白米黄色山墙**（crop_shelf_counter.png）；暖帘只有窄窄两片挂在门口且被货架立柱挡住；玻璃风铃缩成小白点；瓦顶苔藓是几块生硬的绿色多边形 |
| 开放式柜台 | 中央紧凑浅木柜台（无顶棚），正面有贝壳雕花，两名客人并排面对镜头坐圆凳 | 柜台 `width 7.4`（`config.js:41`）过长，斜向横贯画面中右部，占掉大量草地；两名客人被挤在柜台左段且上身被高货架/木牌遮挡；圆木托盘偏小、位置偏左（与货品分离） |
| 四格货架（最大单项偏差） | 概念 01/02 是**柜台后一体式四格木橱柜 + 顶部贝壳暖帘 + 每格上方小雕刻木牌**，格内成组陈列食物/饮品/毛巾/浴具 | 实机是 **4 个彼此分离的高脚小条案**（`scene.js:1137-1178`，`standDeckY=1.34`），上面竖着 4 块宽 0.80×高 0.74 的巨大木牌（`scene.js:208-234, 1171`），比商品本身还大，木牌与立柱直接挡住商品；暖帘在旅馆门上而不在货架上方；完全不是"四格货架" |
| 道具造型与辨识度 | 概念 02 中前景托盘 4 件道具体块饱满、一眼可辨；实机按澳中菜单替换 | `assets.js` 的 8 件核心模型本身较认真，但在 `scene.js:1325` 缩放 + 远距离 + 大木牌遮挡下，Day1 只有毛巾、木浴桶勉强可辨；三明治变成一片扁三角（易与披萨混淆）、橙汁几乎被立柱挡没（crop_items.png）。违反 G10「货架物品清晰可点、一眼可辨」 |
| 动物角色 | 概念 05 圆眼微笑、草帽、浅蓝毛巾，面部朝镜头；刺猬坐木桶、狐狸披浅蓝毛巾、小鹿在树后、角鼠抱橡果、小白鸭踏石、海鸥立木桩 | 狐狸/刺猬面部尚可，但狸猫、小白兔在 3/4 俯角下被草帽檐遮脸或看似背对镜头；大白气泡（`scene.js:1188-1203`）被木牌遮挡且位置飘离头顶；漫步动物过小（crop_guests.png），与概念 05 的丰富庭院角色群差距明显 |
| 温泉 | 圆石池、竹出水口与水柱、清透青绿水面、面朝大海的轻薄蒸汽，石上苔藓与绣球 | `scene.js:921-1003` 温泉像一块平铺的浅青色圆片，20 块低多边形灰石围边、竹出水口细弱；14 个蒸汽 sprite 的 `opacity ≤ 0.13+lantern*0.02`（`scene.js:1724`）几乎看不见；石灯笼/小木灯笼与绣球比例偏小 |
| 码头/海面 | 木栈道带绳索栏杆伸入海中、木桩海鸥、远处白帆船、白色浪花环、波光 | 码头被右边缘裁掉一半；白帆船、空中海鸥、浪花环在画外；海面是近乎纯色青绿平板，波纹贴图与 34 个 sparkle 几乎不可见 |
| 植被 | 圆润分层树冠、大片向日葵与蓝绣球、青苔踏石、丰富小白花与竹篱 | `makePine`/`makeMaple`（`scene.js:624-667`）用 `IcosahedronGeometry(detail 1, flatShading:true)`，呈现明显硬切面多边形块；`makeFlowerCluster` 是细杆+小多面体，稀疏像插签；向日葵只有 4 株且缩在角落；踏石落在镜头外 |
| 色板与光照（三时段） | 午后金阳清爽通透；清晨冷白银蓝海雾、平静玻璃海面；黄昏珊瑚粉→靛蓝天空、海上落日、水面波光光路、灯笼暖光、萤火虫 | 三时段几何同构 ✓，但 `seg_morning.png` 与 `seg_afternoon.png` 几乎只是整体色温微调，均偏苍白高曝光；`seg_dusk.png` 是灰绿+暗紫，**没有落日圆盘（`sunDisc` 在 `[-13,1.2,-30]` 被裁到画外，scene.js:422）、没有水面光路、灯笼暖光弱、萤火虫像均匀白点**。违反 PLAN 3.2 |

### P1-2 渲染开销与资源释放隐患
- **证据**：`audit.js A_init`：861 draw calls、26,582 triangles、1,333 个场景对象、877 geometries；`visual.js` 中段达 1043–1066 calls。`scene.js:1664` `raycaster.intersectObjects(scene.children, true)` 每次点击遍历整场（含天空/海面/全部装饰），而非只测 `interactables`。SwiftShader 实测 `perf_leak.js` 约 930ms/帧（软件渲染参考值，但 861+ 次 draw call 在真实集显上距 PLAN M1「≥50fps」也有风险）。
- **资源释放**：`assets.js` 每次 `buildItem/buildAnimal` 都新建几何，`scene.js:1274 disposeOwned` 只释放带 `_sceneOwned` 标记的几何（仅兜底占位物设置，见 `scene.js:1244, 1269`），由 `FSI.Assets` 构建的客人/货架/托盘/漫步动物几何在移除时不会 dispose；`beginHighlight`（`scene.js:1370`）每次克隆材质。长时间 60 位客人循环存在几何/材质累积风险。
- **修复建议**：合并静态场景（岛、篱笆、植被、瓦垄）几何或用 InstancedMesh；共享道具/动物几何原型；raycast 仅传 `interactables`；把动态创建的几何纳入 dispose 管理；关闭远处小物件的 castShadow。

### P1-3 违反 M0 的 ACESFilmic 色调映射，整体泛白扁平
- **证据**：`src/scene.js:349-350` 写死 `renderer.toneMapping = THREE.NoToneMapping`，`toneMappingExposure = 1.06`；PLAN M0 明确要求「ACESFilmic 色调映射、sRGB 输出」。`config.js:127,134,141,148` 又把 exposure 压到 0.78–0.82，与控制面板里的 hemi/sun 强度叠加后，午后画面像蒙了一层白纱，缺少概念图的柔和 AO、接触阴影与陶土体积感。
- **修复建议**：启用 `THREE.ACESFilmicToneMapping`，重调各时段 exposure/光照强度，补软接触阴影（地面 shadow catcher 或廉价的圆形 AO 贴片）。

### P1-4 云朵/贝壳等待提示没有做到「客人头顶」
- **证据**：3D 客人头顶只有空白对话气泡（`scene.js:1188-1203`）；云朵☁️/贝壳🐚仅出现在左下订单卡 `refs.waitBadge`（`ui.js:121,329`）和客人标签小圆点（`ui.js:287-296,315-318`），且是 0.6/0.3 两段离散切换，没有"缓慢变化"的过渡动画。
- **影响**：G5「头顶云朵/贝壳缓慢变化提示」仅半实现；孩子视线集中在 3D 客人身上，看不到角落里的状态变化。
- **修复建议**：在 3D 气泡内随 `patienceRatio` 插值淡入淡出云朵→贝壳造型（或 Sprite），缓慢放大/变色；保留 UI 圆点作辅助，禁止数字与沙漏。

### P1-5 语音回调大小写不匹配，耐心暂停时间被人为拉长
- **证据**：`src/game.js:362-371` 包装 `wrapped.onEnd/wrapped.onDone`，而 `src/audio.js:222-223` 只识别 `opts.onend`；因此 `pauseReasons.speech` 只能靠 `speechWatchdog`（`game.js:376-380` 最长 14 秒）超时清除，用户 End 回调从不触发。
- **影响**：虽然不耗耐心（暂停反而更宽松），但长句播完后仍可能多冻结 5–10 秒耐心计时，链式为 `speakGuarded` 提供的 `onEnd` 回调全部不会执行；属于隐蔽契约错误。
- **修复建议**：统一为小写 `onend`（并兼容 `onEnd`），`speakGuarded` 用 audio 的真实 `onend` 解除暂停，watchdog 仅作兜底。

### P1-6 状态持久化小漏洞
- **证据**：`src/game.js:72-129, 131-150` 的 `defaultState/loadState/saveState` 均未持久化 `muted`（刷新后静音开关复原、音频恢复）；`state.servedInSegment` 加载时只做 `Math.max(0, ...)`（`game.js:104`），未夹紧到 `< CFG.guestsPerSegment`，损坏存档可直接跳过时段。
- **影响**：家长设置的静音不保留；异常存档破坏每 10 位推进节奏。
- **修复建议**：`muted` 纳入存档；`servedInSegment` 夹紧 `[0, 9]`；为存档加版本号并做结构校验。

---

## P2 · 打磨项

1. **动物中文名不一致**：`src/game.js:29` 用「小角鼠」，`src/ui.js:33` 用「小松鼠」，同一物种两种称呼；建议统一为概念文档中的「小角鼠」。
2. **Proxy 关键词兜底是契约事故的温床**：`src/game.js:1094-1128` 对未知回调按字符串关键词猜测，直接导致 `onRepeatEach` 命中 `replayOrder`、`onCloseStickers`/`onOpenStickers` 靠模糊匹配侥幸工作。建议移除 Proxy，改为严格显式回调表并在启动时校验 UI 所需回调齐全。
3. **`detectShelfItemMode()` 正则扫描函数源码**：`src/game.js:229-235` 用 `String(world.setShelfItems)` 判断传对象还是 id，属于脆弱的跨模块推断；应改为固定传物品对象。
4. **贴纸册与休息卡字号偏小**：`styles.css:651-653` 贴纸英文/描述仅 10px，不符合「大字号」儿童向要求；建议 ≥12–13px 并增大卡片间距。夜晚休息 45:00 超大数字（56px，`styles.css:696`）虽是规格要求，但可加月亮圆缺/柔和分钟文案弱化数字压迫感。
5. **缺少「温和退回全部」按钮**：PLAN 3.3 提及温和退回按钮，目前仅能逐格点击托盘槽位退回（`ui.js:241-245`）；建议加一个低视觉权重的「放回货架」按钮。
6. **空白气泡与选中态脱节**：3D 气泡始终空白且位置偏移（`scene.js:1430` 的横向偏移 + 木牌遮挡），建议与选中客人、提示高亮联动。
7. **平板窄屏需实机复验**：`styles.css:744-761` 在 <900px 将订单卡与托盘上下堆叠，可能压住客人下半身与托盘 3D 锚点；建议用触控设备实测热区与遮挡。
8. **花瓣/萤火虫粒子规格**：`scene.js:1603-1633` 花瓣全岛飘、黄昏萤火虫半径偏大偏亮，可能干扰视觉聚焦；可按概念 04 缩小并降低密度。

---

## 已做得好的地方（迭代时请勿误伤）

- **零惩罚红线守得极干净**：全项目无红叉、无扣分、无失败弹窗、无失败音/警报音；WebAudio 音量上限 0.11（`src/audio.js:19`），音效均为柔和正弦/三角波琶音；久候 `dismissGuest(index,'wave')` 挥手离开、3 次未改正 `dismissGuest(index,'sad')` 落寞离开，均不扣金币/贴纸/难度（`src/game.js:479-499, 752-774`）。
- **道具与动物资产建模认真**：`src/assets.js:223-530` 的 20 件道具采用圆角 Extrude/Lathe/圆润倒角与哑光黏土材质；8 种动物（`assets.js:667-895`）具备圆眼高光、腮红、草帽、围巾、刺猬 30 根背刺、松鼠抱橡果与蓬尾等细节；7 种姿势含平滑阻尼插值（`assets.js:900-1011`）。这是全项目最有价值的资产，应保留并只调整陈列比例与镜头。
- **玩法机制骨架基本齐全**：双座位并行、3D 点击物品进托盘、提示=中文释义+图标高亮（`/tmp/qa/audit.js E_hint_ui` 显示 `🧺毛巾 · Towel`）、无限重听且耐心暂停、漫步动物摸摸+入座队列（`game.js:582-628`）、金币只收藏、14 枚贴纸及全套解锁条件（`config.js:102-117`, `game.js:837-855`）、每 10 位推进时段（`game.js:803-819`）、45 分钟绝对时间戳持久化且普通模式无跳过入口（`audit.js NORMAL_MODE` → `hasDebugApi:false, skipBtnDisplay:"none"`）。
- **工程红线达标**：`index.html` 纯经典 `<script>` + 本地 `vendor/three.min.js`，`file://` 下 0 console error、0 外部网络请求（`audit.js Z_errors/Z_external_requests`）。
- **UI 液态玻璃质感与配色在线**：`styles.css:62-91` 的细白内描边+毛玻璃、海蓝/奶油/珊瑚配色、顶部 HUD 排版与客人切换标签观感干净，修好数据契约后可直接使用。
- **点击防重复触发设计正确**：`src/game.js:1174-1180` 统一用 `pointerdown` 处理鼠标/触控，`click` 为空实现，避免慢帧率下双触发把物品二次退回。

---

## 下一轮完整迭代的优先级顺序

1. **P0-1 恢复渲染循环**：`frame()` 补 `renderer.render` + boot 后首帧渲染。先让实机画面真正动起来，否则后续所有视觉工作都无法验证。
2. **P0-2 重写 UI↔game 数据契约**：统一 `setTray / setOrders / showToast / showNightRest / onRepeatEach` 五处接口，删掉 Proxy 模糊兜底；补 24 组托盘状态与 14 项决策的自动化回归。
3. **P0-3 / P0-5 / P0-6 修复内容呈现**：订单英文句子、单客人 TTS 聚焦、45 分钟倒计时按绝对时间戳、Toast 双语与成功态。
4. **重新取实机截图（禁止手工 render）与概念图并排放大对比**，再进入美术重构，避免再次基于假象迭代。
5. **镜头与全岛构图重构**：拉远相机并转到更接近概念 01 的正面 3/4 方位，让完整海岛、白浪花环、天空云朵、木栈道码头、白帆船、前景踏石全部入画，旅馆正面木廊与暖帘朝向镜头，柜台缩短并正置。
6. **四格货架重做 + 道具可读性**：按概念 02 改为柜台后一体化四格木橱柜 + 顶部贝壳暖帘 + 小雕刻木牌；放大道具、让 8 件核心物品在 3/4 镜头下一眼可辨且热区无遮挡。
7. **光照/材质/植被升级**：启用 ACESFilmic、补接触阴影与陶土层次；柔化树冠与石块切面，增加向日葵/蓝绣球/小白花密度；三时段做出清晨冷白薄雾、午后通透金阳、黄昏落日圆盘+水面波光+发光灯笼的明显差异。
8. **性能与工程收尾**：静态合批/InstancedMesh、raycast 仅测 interactables、动态几何 dispose、持久化 muted 与夹紧 servedInSegment；最后跑全链路 60 位客人 + 慢帧连点 + 平板触控 + 贴纸册/休息持久化回归。

---

# 第二轮完整迭代记录（独立评审反馈闭环）

> 评审后已按 P0 → P1 → P2 顺序完成一轮完整迭代，并重新运行实机验证。以下为关闭情况与最终验收结果。

## P0 关闭情况（6/6 全部关闭）

| 编号 | 修复内容 | 验证结果 |
| --- | --- | --- |
| P0-1 渲染循环 | `src/scene.js` `update()` 末尾补 `renderer.render(scene, camera)`（此前误插在 `create()`） | 不强制渲染时 `renderer.info.render.calls=543`，客人/货架/时段变化均由帧循环自行刷新 |
| P0-2 托盘契约 | `game.js trayPayload()` 改为显式对象 `{slots, capacity, filled, canDeliver}`；`ui.js setTray()` 按 capacity/filled 渲染 | 1/2 件显示「1/2 件」且递送禁用；2/2 件可递送；座位 0/1 槽位数均正确；「放回货架」按钮可用 |
| P0-3 订单英文与 TTS | `ordersPayload()` 补 `orderText`；`ui.js` 兼容字段；`spawnGuest()` 仅播报当前选中客人，切座/离场补位时播报 | 订单卡显示 `"Hello! I'd like a towel and a bath bucket, please."`；双客人不再互相 cancel |
| P0-4 逐件复述 | 显式注册 `onRepeatEach: spellOut`；移除 Proxy 模糊兜底改为严格回调表；递送前先逐件高亮复述再结算 | 点击「逐件复述」录得逐词序列 `["Towel","Bath bucket"]`；递送后成功结算 |
| P0-5 45 分钟倒计时 | `ui.js showNightRest()` 读 `secondsRemaining` 并以 `restEndsAt` 绝对时间戳计时，新增 `setRestCountdown()` | 倒计时 `45:00 → 44:58` 正常递减；刷新持久化、次日切换正常；普通模式无跳过入口 |
| P0-6 Toast 双语 | `ui.js showToast()` 支持 `(text, opts)` 与中英混排拆分及 `tone→kind` 映射 | 成功递送显示 `Wonderful!` / `送好啦，金币 +1 🌊`，`data-kind=success` |

## P1/P2 迭代成果

- **P1-1 场景视觉重构**（`src/config.js` + `src/scene.js`）：相机拉远并旋转庭院，完整海岛、白浪花环、天空云朵、完整木栈道、白帆船、海鸥、踏石全部入画；旅馆正面木廊与贝壳暖帘朝向镜头；四格货架重做为柜台后一体式木橱柜 + 顶部贝壳暖帘 + 小雕刻图标木牌；8 件核心物品放大成组陈列；树冠圆润、向日葵/绣球/小白花加密；温泉竹出水口与可见蒸汽；黄昏落日圆盘、波光与灯笼光晕。
- **P1-2 性能与资源**：`raycast()` 只测 `interactables`；静态竹篱/瓦垄/植被/粒子/波光大量 InstancedMesh 合批；道具原型缓存与动态几何 dispose。draw calls 由 **861–1066 降至 524–543**，12 位客人连续服务后无几何泄漏。
- **P1-3 色调映射**：启用 `THREE.ACESFilmicToneMapping` + sRGB，重调四时段光照与接触阴影；清晨冷白薄雾、午后金阳、黄昏落日与萤火虫肉眼区分明显。
- **P1-4 头顶等待提示**：客人 3D 气泡内随 `patienceRatio` 缓慢淡入淡出云朵→贝壳，无数字与沙漏。
- **P1-5 语音回调**：统一 `onend`/`onEnd`，耐心暂停由真实播报结束解除，watchdog 仅兜底。
- **P1-6 持久化**：`muted` 纳入存档，`servedInSegment` 夹紧 `[0,9]`。
- **P2 打磨**：统一「小角鼠」命名；贴纸册英/描述字号提至 12–12.5px；新增「放回货架」按钮；平板 1024×768 布局实机验证无遮挡。

## 最终回归验收

| 项目 | 结果 |
| --- | --- |
| 3D 点击 → 托盘 → 递送前逐件复述 → 成功结算 | 通过（金币 +1、贴纸解锁、双语成功提示） |
| 3 次未改正 → 落寞离开 | 通过（wa 1→2→3，客人离场补位，金币不扣） |
| 久候挥手离开、零惩罚 | 通过 |
| 每 10 位客人推进时段 | 通过（第 10 位后 morning → afternoon） |
| 黄昏后真实 45 分钟强制休息与持久化 | 通过（刷新不重置，普通模式无跳过入口） |
| 贴纸册 / 漫步动物摸摸入座 / 静音 | 通过 |
| 连续 12 位客人压力测试 | 通过（金币 12、贴纸 11、draw calls 524 稳定） |
| `file://` 双击运行 / 0 console error / 0 外部请求 | 通过 |
| 平板 1024×768 与桌面 1600×900 布局 | 通过 |
