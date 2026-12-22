# PVE 关卡前端对接

使用 ioGame WebSocket，主指令 12。登录后携带 token，玩家身份取自服务端会话。
RequestProto.Data 为业务对象 JSON.stringify 一次的字符串，响应成功后 JSON.parse(response.data) 一次。
先判断 success，失败时展示 msg，不解析 data。路由以请求头 cmd、subCmd 为准。

## 公共报文

### 请求外层 RequestProto

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| token | string | 是 | 登录返回的令牌。登录会话决定用户身份 |
| Data | string | 有参时必填 | 大写 D。传 JSON 对象序列化后的字符串。12-6、12-9 可省略或传 "{}" |
| method | int32 | 否 | 建议与请求 subCmd 相同。实际路由取自 WebSocket 消息头 |
| id | int64 | 否 | 本模块不读取。房间、关卡、章节编号均放在 Data 内 |
| address | string | 否 | 不用传钱包地址 |
| pageNum | int32 | 否 | 不分页，省略 |
| pageSize | int32 | 否 | 不分页，省略 |

### 响应及推送外层 ResponseProto

| 字段 | 类型 | 说明 |
|---|---|---|
| success | boolean | 表示请求处理或推送是否成功。战斗失败也可以是成功结算，胜负看 winner |
| code | int32 | 本模块成功为 200，参数、业务和服务错误均使用 500 |
| msg | string | 成功为“成功”，失败时包含原因 |
| data | string | 小写 d。成功时解析一次得到本文业务对象。失败时可能缺失、为 null 或空串 |
| method | int32 | 当前回包的子指令。12-2 的回合结果为 200，结算为 201，与 code 分开判断 |

例如查询第一章，消息头为 cmd=12、subCmd=7。以下展示编码前的请求和失败响应示例。

```json
{"token":"示例令牌","method":7,"Data":"{\"chapterId\":1}"}
```

```json
{"success":false,"code":500,"msg":"章节不存在或未开放","method":7}
```

下文类型为业务 JSON 的取值范围。int32、int64 均为整数，T[] 表示数组，空数组表示暂无记录。
房间号、单位编号、余额等 int64 字段按数字下发。若可能超过 JavaScript 安全整数范围，应在解析原始 data 时使用保留整数精度的解析器，避免先转 Number 再转字符串。

## 调用顺序

| 子指令 | Data 示例 | 用途 |
|---|---|---|
| 6 | `{}` | 章节选择页，读取 chapterList |
| 7 | `{"chapterId":1}` | 关卡地图，读取 stageList |
| 8 | `{"stageId":1001}` | BOSS、奖励和评分预览 |
| 9 | `{}` | 首页继续挑战、进度和本地道具 |
| 0 | `{"stageId":1001}` | 创建房间，返回 roomId、boss、bossLv、chapterId、stageId、maxRound |
| 1 | `{"roomId":123,"heroIds":[1],"elvesIds":[]}` | 加入本人持有的阵容，同类编号不能重复 |
| 2 | `{"roomId":123}` | 执行一回合，等待 200 推送 |
| 5 | `{"roomId":123}` | 快速完成，等待 201 推送 |
| 4 | `{"roomId":123}` | 恢复未过期房间，含双方单位及当前回合 |
| 3 | `{"roomId":123}` | 已结束战斗重试结算，成功通过 201 回放本人回执 |

先注册 200、201 监听再发起战斗。房间保存后有效期 60 秒，推进回合会续期。正常结束自动结算。
重试收到同一 roomId 的 201 时只展示一次奖励。旧版只传 bossId 的自由挑战不会推进关卡或入账。

## 查询接口

### 12-6、12-7、12-9 共用的返回字段

| 字段 | 类型 | 说明 |
|---|---|---|
| currentChapterId | int32 | 推荐关卡所属章节。没有推荐关卡时为 0 |
| currentStageId | int32 | 推荐关卡编号。可能不属于 12-7 当前查看的章节 |
| currentStageName | string | 推荐关卡名称，无推荐时为空串 |
| passedStageCount | int64 | 全部开放配置中历史最高星级大于 0 的关卡数，重复通关不累加 |
| totalStar | int32 | 玩家在全部开放关卡获得的最高星级之和。注意与章节对象的 totalStar 区分 |
| allCompleted | boolean | 至少有一个开放配置且全部通关时为 true。没有配置或仍有关卡锁定时为 false |

下面为业务对象节选。6、7、9 的 currentStageId 指向全局排序最靠前的已解锁未通关关卡。
没有可挑战的新关卡时 currentStageId 和 currentChapterId 均为 0，是否全部完成看 allCompleted。

### 12-6 章节

**请求**　无业务参数。**返回**　共用进度字段和 chapterList（Chapter[]）。列表含锁定章节，按章节 sort、chapterId 升序。

| chapterList[] 字段 | 类型 | 说明 |
|---|---|---|
| chapterId | int32 | 章节业务编号，传给 12-7 |
| chapterName | string | 章节标题 |
| description | string | 章节介绍，可为空串 |
| icon | string | 章节图标资源名，可为空串 |
| background | string | 地图背景资源名，可为空串 |
| totalStage | int32 | 本章启用的关卡数，含锁定关卡 |
| passedStage | int64 | 本章已通关数量 |
| totalStar | int32 | 本章可获得的星级上限，等于 totalStage × 3 |
| obtainedStar | int32 | 本章已获得的历史最高星级之和 |
| unlocked | boolean | 是否满足章节前置条件。false 时可展示解锁提示 |
| completed | boolean | 本章至少有一关且全部通关时为 true |
| preStageId | int32 | 要求先通关的关卡业务编号，0 为无前置要求 |
| unlockDesc | string | 未解锁时的提示，例如“通关关卡 1005 后解锁”。已解锁时为空串 |

```json
{"currentChapterId":1,"currentStageId":1001,"chapterList":[
  {"chapterId":1,"chapterName":"迷雾森林","description":"","icon":"chapter_01","background":"map_01",
   "totalStage":2,"passedStage":0,"totalStar":6,"obtainedStar":0,"unlocked":true,"completed":false,"preStageId":0,"unlockDesc":""}
]}
```

### 12-7 地图

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| chapterId | int32 | 是 | 取 12-6 的 chapterList[].chapterId，必须为正整数 |

**返回**　除共用进度字段外，还包含以下字段。查询已启用但未解锁的章节时，关卡状态均为锁定。

| 字段 | 类型 | 说明 |
|---|---|---|
| chapterId | int32 | 本次查询的章节编号 |
| chapterName | string | 本章名称 |
| background | string | 本章地图背景资源名 |
| stageList | Stage[] | 按关卡 sort、stageNo 升序排列，未配置时为 [] |

#### Stage 关卡字段（12-7 列表元素和 12-8 顶层共用）

| 字段 | 类型 | 说明 |
|---|---|---|
| stageId | int32 | 全局关卡业务编号，传给 12-8、12-0 |
| chapterId | int32 | 所属章节编号 |
| stageNo | int32 | 章内显示序号，例如 1-3 中的 3。不能代替 stageId |
| stageName | string | 关卡名称 |
| stageType | int32 | 1 普通，2 精英，3 BOSS |
| status | int32 | 0 锁定，1 已解锁未通关，2 已通关可重打。锁定时禁用挑战按钮 |
| star | int32 | 历史最高星级，0 未通关，1～3 已通关 |
| icon | string | 地图节点图标资源名 |
| posX | int32 | 地图节点横坐标，使用项目地图坐标系 |
| posY | int32 | 地图节点纵坐标 |
| recommendPower | int64 | 建议战力，仅供展示，不参与建房校验 |

```json
{"chapterId":1,"chapterName":"迷雾森林","background":"map_01","currentStageId":1001,"stageList":[
  {"stageId":1001,"stageNo":1,"stageName":"森林入口","stageType":1,"status":1,"star":0,"icon":"stage_normal","posX":120,"posY":180,"recommendPower":1000},
  {"stageId":1002,"stageNo":2,"stageName":"巨木守卫","stageType":3,"status":0,"star":0,"icon":"stage_boss","posX":280,"posY":320,"recommendPower":2000}
]}
```

status 为 0 锁定、1 可挑战、2 已通关可重复挑战。stageType 为 1 普通、2 精英、3 BOSS。
资源名和坐标由策划与 Cocos 约定。推荐战力仅供展示。

### 12-8 详情

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| stageId | int32 | 是 | 取 12-7 的 stageList[].stageId，必须为正整数 |

**返回**　包含完整的 Stage 字段及以下附加字段。锁定关卡可看详情，建房时会再次校验。

| 字段 | 类型 | 说明 |
|---|---|---|
| description | string | 关卡介绍 |
| background | string | 战斗场景背景资源名，与 12-7 地图背景用途不同 |
| maxRound | int32 | 最大可战斗回合数，超过后判玩家失败 |
| twoStarRound | int32 | 二星回合上限，含该回合 |
| threeStarRound | int32 | 三星回合上限，含该回合。优先判三星 |
| energyCost | int32 | 单次消耗体力，目前固定 0 |
| dailyLimit | int32 | 每日次数上限，目前固定 0 表示不限 |
| dailyCount | int32 | 预留的今日次数，目前固定 0 |
| canChallenge | boolean | 章节和关卡前置条件均满足时为 true，阵容在 12-1 校验 |
| firstPassed | boolean | 历史是否已通关。true 时仍返回首通奖励预览，前端应标记首通已完成，重打不再抽取 |
| boss | Fighter | 见下文战斗单位字段。详情额外包含 bossId、bossName、adDef |
| firstRewards | Reward[] | 首次胜利额外抽取的奖励预览，未配置时为 [] |
| normalRewards | Reward[] | 每次胜利均抽取的奖励预览，含首通，未配置时为 [] |

#### Reward 奖励预览字段

| 字段 | 类型 | 说明 |
|---|---|---|
| rewardType | int32 | 1 普通，2 首通 |
| itemType | int32 | 1 金币，2 经验，3 游戏内道具 |
| itemId | int32 | 道具业务编号。金币和经验为 0 |
| amount | int64 | 这一条命中时的发放数量，正整数 |
| probability | int32 | 0～10000，0 不掉落，3000 为 30%，10000 必得。每条独立抽取 |

包含地图关卡字段，另有以下信息。实际 BOSS 属性以服务端按等级计算后的结果为准。

```json
{"stageId":1001,"description":"","background":"battle_forest","maxRound":150,
 "twoStarRound":20,"threeStarRound":10,"canChallenge":true,"firstPassed":false,
 "energyCost":0,"dailyLimit":0,"dailyCount":0,
 "boss":{"bossId":101,"bossName":"守卫","lv":10,"hp":5000,"ad":200,"attr":1,"speed":80},
 "firstRewards":[{"rewardType":2,"itemType":1,"itemId":0,"amount":500,"probability":10000}],
 "normalRewards":[{"rewardType":1,"itemType":1,"itemId":0,"amount":100,"probability":10000}]}
```

首次获胜同时抽取两组，重复获胜只抽普通组。每项独立判定，概率单位为万分之一。
itemType 为 1 金币、2 经验、3 游戏内道具。第一期不扣体力，无每日次数限制。

### 12-9 进度

**请求**　无业务参数。**返回**　共用进度字段及以下字段。

| 字段 | 类型 | 说明 |
|---|---|---|
| lastPassedStageId | int32 | 最近一次获胜的关卡编号，含重复挑战。尚未通关为 0 |
| pveItems | object[] | 当前玩家关卡道具余额，按 itemId 升序，无道具为 [] |
| pveItems[].itemId | int32 | 本地道具业务编号，对应奖励预览中的 itemId |
| pveItems[].amount | int64 | 当前持有总量，区别于 201 中的本次增量 |

```json
{"currentChapterId":1,"currentStageId":1002,"currentStageName":"巨木守卫","lastPassedStageId":1001,
 "passedStageCount":1,"totalStar":3,"allCompleted":false,"pveItems":[{"itemId":8,"amount":2}]}
```

pveItems 为关卡内道具余额，不计入链上 ERC1155 背包。lastPassedStageId 表示最近一次获胜的关卡。

## 战斗接口

### 12-0 创建房间

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| stageId | int32 | 关卡模式必填 | 正整数。传入后 BOSS 和等级由服务端决定，同时传 bossId、bossLv 无效 |
| bossId | int64 | 仅旧版自由挑战必填 | 仅在省略 stageId 时使用。自由挑战不更新关卡进度 |
| bossLv | int32 | 否 | 旧版自由挑战缩放等级，默认 10 |

| 返回字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 房间编号，后续 12-1～12-5 原样传回 |
| chapterId | int32 | 本次挑战章节，自由挑战为 0 |
| stageId | int32 | 本次挑战关卡，自由挑战为 0 |
| boss | Fighter | BOSS 战斗单位，编号取 fighterId |
| bossLv | int32 | 本次 BOSS 属性缩放使用的等级 |
| maxRound | int32 | 房间最大战斗回合数 |

建房成功示例（单位属性节选）

```json
{"roomId":123,"chapterId":1,"stageId":1001,"bossLv":10,"maxRound":150,
 "boss":{"fighterId":101,"name":"守卫","lv":10,"hp":5000,"maxHp":5000,"ad":200}}
```

### 12-1 加入阵容、12-4 查询房间

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| roomId | int64 | 是 | 两个接口都传当前用户创建的房间编号 |
| heroIds | int64[] | 12-1 二选一或同时传 | 英雄实例编号列表，省略视为空数组，同类编号不可重复 |
| elvesIds | int64[] | 12-1 二选一或同时传 | 精灵实例编号列表，省略视为空数组，不可重复，最多 100 个 |

12-1 至少选择一个可用单位，成功后不能重复加入。12-4 只传 roomId，查询不会续期。
两个指令均返回以下房间对象。

| 返回字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 当前房间编号 |
| userId | int64 | 房主用户编号 |
| chapterId | int32 | 章节编号，自由挑战为 0 |
| stageId | int32 | 关卡编号，自由挑战为 0 |
| roundNumber | int32 | 当前已推进到的回合，初始为 0 |
| maxRound | int32 | 战斗回合上限 |
| settled | boolean | 房间结算标记。成功结算后房间会被清理，结果以 201 为准 |
| winner | int32 | 房间胜负标记，0 未定，1 玩家胜，2 BOSS 胜 |
| boss | Fighter | bosses 首个元素的副本，不要重复渲染。无敌人时省略 |
| bosses | Fighter[] | 敌方阵容，当前一名 BOSS。无敌人时省略 |
| players | Fighter[] | 己方阵容，先英雄后精灵。加入前为 [] |

#### Fighter 战斗单位字段

适用于 12-0、12-1、12-4 和 12-8。以服务端实际数值驱动展示。

| 字段 | 类型 | 说明 |
|---|---|---|
| fighterId | int64 | BOSS、英雄或精灵的业务编号，对应回合事件中的攻守双方编号 |
| templateId | string | 客户端单位模板编号，保留前导零 |
| name | string | 单位显示名称 |
| lv | int32 | 单位等级 |
| star | int32 | 单位自身星级，与关卡评分独立 |
| attr | int32 | 五行属性，0 金、1 木、2 水、3 火、4 土 |
| voca | int32 | 职业编号，精灵当前填 0 |
| hp | int64 | 当前生命值，降到 0 表示阵亡 |
| maxHp | int64 | 最大生命值 |
| ad | int64 | 实际攻击力 |
| defenceGrowth | int64 | 战斗使用的防御值 |
| dodge | int64 | 闪避属性值 |
| pierce | int64 | 穿透属性值 |
| critical | int64 | 暴击属性值 |
| speed | int64 | 速度属性值 |
| block | int64 | 格挡属性值 |
| curePercent | int64 | 治疗比例属性值 |
| serverAttr | object | 客户端属性对象，子字段均为 int64，映射见下表 |
| bossId | int64 | 仅 12-8 的 boss 对象提供，等于 fighterId |
| bossName | string | 仅 12-8 提供，等于 name |
| adDef | int64 | 仅 12-8 提供，原始防御配置，可缺省。战斗展示取 defenceGrowth |

| serverAttr 子字段 | 对应 Fighter 字段 |
|---|---|
| hp、maxHp | hp、maxHp |
| attack | ad |
| defence | defenceGrowth |
| pierce、dodge、critical | 同名属性 |
| speed、block、curePercent | 同名属性 |

### 12-2 推进回合、12-3 重试结算、12-5 快速完成

三个接口均只需传 `{"roomId":123}`。roomId 为必填 int64，取自 12-0。不要上传胜负、星级或奖励。

| 请求 | 成功时监听 | 失败处理 |
|---|---|---|
| 12-2 | 12-200 播放本回合，终局再收 12-201。已处于终局时可能直接收到 201 | 收到 12-2 错误后按 msg 处理。超时先用 12-4 核对回合，避免多推进一次 |
| 12-3 | 12-201 返回结算结果，已结算关卡可回放本人回执 | 收到 12-3 战斗尚未结束时继续战斗。房间过期且没有回执时无法恢复 |
| 12-5 | 仅 12-201，不逐回合发送 200 | 收到 12-5 错误时检查房间及阵容 |

以上接口均不用等待同子指令的成功响应。若 12-201 本身 success=false，保留房间编号并尽快调用 12-3。

### 12-200 回合推送

服务端主动发送，无请求参数。

| 返回字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 对应战斗房间，过滤其他房间的推送 |
| round | int32 | 本次回合号，从 1 开始 |
| winner | int32 | 0 继续，1 玩家胜，2 BOSS 胜。非 0 时停止请求下一回合，等待 201 |
| events | AttackEvent[] | 按数组顺序播放，超出回合上限判负时可能为空 |

| events[] 字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 事件所属房间 |
| round | int32 | 事件所属回合 |
| attackerFighterId | int64 | 攻击方单位编号 |
| attackerName | string | 攻击方名称 |
| defenderFighterId | int64 | 防守方单位编号 |
| defenderName | string | 防守方名称 |
| damage | int64 | 本次伤害值，血条以服务端最新生命值为准 |
| dodged | boolean | 是否闪避 |
| crit | boolean | 是否暴击 |
| blocked | boolean | 是否格挡 |
| cohere | string | 五行克制描述，如“金克木” |
| attackerNewHp | int64 | 动作后攻击方生命值 |
| defenderNewHp | int64 | 动作后防守方生命值 |
| isDead | boolean | 防守方是否阵亡 |
| winner | int32 | 事件内固定为 0。回合胜负读外层 winner |
| actionType | int32 | 动作表现编号 0、1、2，供前端选择动画 |

```json
{"roomId":123,"round":8,"winner":1,"events":[
  {"roomId":123,"round":8,"attackerFighterId":1,"attackerName":"英雄",
   "defenderFighterId":101,"defenderName":"守卫","damage":250,"dodged":false,
   "crit":true,"blocked":false,"cohere":"金克木","attackerNewHp":800,
   "defenderNewHp":0,"isDead":true,"winner":0,"actionType":1}
]}
```

### 12-201 结算

服务端主动发送，无请求参数。下表为关卡模式完整返回字段。旧版自由挑战仅返回 roomId、round、winner、settleTime 和 rewards 中的 win、gold、exp。

| 返回字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 本场房间编号。重试回放时保持不变 |
| chapterId | int32 | 本场所在章节 |
| stageId | int32 | 本场挑战的关卡 |
| round | int32 | 结算回合号，超限判负时可能为 maxRound + 1 |
| winner | int32 | 1 玩家胜，2 玩家败 |
| star | int32 | 本次星级，失败为 0，胜利为 1～3 |
| bestStar | int32 | 结算后历史最高星级，本次失败不降低 |
| firstPass | boolean | 仅首次胜利为 true。与 12-8 的历史状态 firstPassed 区分 |
| nextStageId | int32 | 全局推荐的未通关关卡，无推荐为 0。重打旧关时可能跨章，失败时可能仍是本关 |
| unlockChapterId | int32 | 本次首通解锁的首个章节编号，无新增为 0。刷新 12-6 获取全部状态 |
| settleTime | int64 | Unix 时间戳，毫秒 |
| rewards | object | 本次实际奖励合计，已包含命中的首通奖励 |
| rewards.win | boolean | 玩家是否获胜，等同 winner 为 1 |
| rewards.gold | int64 | 本次获得金币数量，失败为 0 |
| rewards.exp | int64 | 本次获得经验数量，失败为 0 |
| rewards.items | object[] | 本次命中的道具明细，无掉落为 []。同一道具可能有多条 |
| rewards.items[].itemType | int32 | 固定为 3，游戏内道具 |
| rewards.items[].itemId | int32 | 道具业务编号 |
| rewards.items[].amount | int64 | 本条实际发放数量，余额查询用 12-9 |

```json
{"roomId":123,"chapterId":1,"stageId":1001,"round":8,"winner":1,"star":3,"bestStar":3,
 "firstPass":true,"nextStageId":1002,"unlockChapterId":0,
 "rewards":{"win":true,"gold":600,"exp":0,"items":[]},"settleTime":1760000000000}
```

winner 为 1 胜利、2 失败。失败得 0 星，获胜按回合数小于等于三星、二星门槛依次判定，否则 1 星。
bestStar 保留最高分。nextStageId 为当前推荐的新关卡，失败时可重试原关卡。
unlockChapterId 仅在首通过程解锁新章节时非 0。收到成功回执后刷新地图和账户。
结算报错时在房间过期前用 12-3 重试。

## 服务端配置

先执行 [PostgreSQL 建表脚本](pve-stage.sql)。以下示例仅用于空测试库，先将 101、102 替换为 boss 表中有效的 boss_id。
章节和关卡的 state 为 0 表示开放，前置编号为 0 表示无限制。跨章时将新章节的 pre_stage_id 指向上一章末关。
每关只配置一个 BOSS，关卡奖励独立配置，不继承 boss 表的金币和经验。

```sql
INSERT INTO pve_chapter(chapter_id,chapter_name,icon,background)
VALUES (1,'迷雾森林','chapter_01','map_01');
INSERT INTO pve_stage(stage_id,chapter_id,stage_no,stage_name,stage_type,boss_id,pre_stage_id,
                      recommend_power,icon,background,pos_x,pos_y)
VALUES (1001,1,1,'森林入口',1,101,0,1000,'stage_normal','battle_forest',120,180),
       (1002,1,2,'巨木守卫',3,102,1001,2000,'stage_boss','battle_forest',280,320);
INSERT INTO pve_stage_reward(stage_id,reward_type,item_type,item_id,amount)
VALUES (1001,1,1,0,100),(1001,2,1,0,500),(1002,1,2,0,50),(1002,2,3,8,2);
```
