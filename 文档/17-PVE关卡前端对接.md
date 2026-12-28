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
| pageNum | int32 | 否 | 外层省略，12-16 在 Data 内分页 |
| pageSize | int32 | 否 | 外层省略，12-16 在 Data 内分页 |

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

1. 12-6 取章节，12-7 取地图，12-9 取进度和红点。地图节点按 status 和 isCurrent 渲染。
2. 14-0 查询阵容，14-1 保存阵容。12-8 查看关卡，选好英雄或精灵 NFT 后用 12-14 校验。
3. 12-0 建房，12-1 确认上阵。12-2 每次推进一回合，三倍速由客户端控制，跳过使用 12-5。
4. 12-201 返回胜负。胜利后保留 battleId，监听 12-202，断线或未收到推送时用 12-15 查询。确认后再展示实际掉落和下一关。
5. 主线只由后端调用 settleStageRewards。客户端不要再发 fightStage，该自助入口独立发经验，可能占用次数，不能代替主线胜利。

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

地图以后台扫链表 `exp_stage.stage_id` 关联本地节点。前端只绘制返回的节点，按 stageNo 定位，不能使用数组下标补关。没有节点的章节不出现在 12-6。关闭或战斗配置待同步的节点显示为灰色（status=3），删除后台配置后隐藏节点，重新配置相同编号时恢复原进度。

每章 30 个位置。第 1～30 关在第一章，第 31 关是第二章第 1 个位置，第 200 关是第七章第 20 个位置。仅有 1～10 关时返回一章十个节点。默认按编号逐关解锁，缺号不会跳过前置关。坐标按 720 宽、左下角原点提供，已有自定义坐标优先。

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| chapterId | int32 | 是 | 取 12-6 的 chapterList[].chapterId，必须为正整数 |

**返回**　除共用进度字段外，还包含以下字段。查询已启用但未解锁的章节时，关卡状态均为锁定。

| 字段 | 类型 | 说明 |
|---|---|---|
| chapterId | int32 | 本次查询的章节编号 |
| chapterName | string | 本章名称 |
| background | string | 本章地图背景资源名 |
| stageList | Stage[] | 按关卡 sort、stageNo 升序排列，只包含后台已有配置的节点 |

#### Stage 关卡字段（12-7 列表元素和 12-8 顶层共用）

| 字段 | 类型 | 说明 |
|---|---|---|
| stageId | int32 | 全局关卡业务编号，传给 12-8、12-0 |
| chapterId | int32 | 所属章节编号 |
| stageNo | int32 | 章内显示序号，例如 1-3 中的 3。不能代替 stageId |
| stageName | string | 关卡名称 |
| stageType | int32 | 1 普通，2 精英，3 BOSS |
| status | int | 0 前置未通过，1 已解锁，2 已通关，3 已关闭或未同步。1、2 仍需校验凭证 |
| isCurrent | bool | 仅地图列表返回，显示玩家头像 |
| isOpen / isHero | bool | 后台开放开关、是否要求英雄 NFT。false 的 isHero 表示精灵 |
| minLv / dailyLimit | int | 最低等级、每关每个 NFT 每日上限。0 次上限表示不限 |
| expMin / expMax | number | 本次后台结算抽取钱包经验的闭区间 |
| uri | string | 后台资源原值，可为 ipfs 地址 |
| contractStageType / configBlock | number | 合约类型 0 普通、1 单体，及同步块高。单体按本地配置区分精英和 BOSS |
| star | int32 | 历史最高星级，0 未通关，1～3 已通关 |
| icon | string | 地图节点图标资源名 |
| posX | int32 | 地图节点横坐标，使用项目地图坐标系 |
| posY | int32 | 地图节点纵坐标 |
| recommendPower | int64 | 建议战力，仅供展示，不参与建房校验 |

未同步时链字段可能缺失。章节与地图都返回 sceneBackground（挑战背景）和 battleBackground（战斗背景），background 用于地图。章节另有 startStageId、endStageId。


### 12-8 详情与 12-14 预检

Data 示例 `{"stageId":1,"nftId":"42"}`。stageId 是必填正整数。nftId 为十进制字符串，12-8 可省略，12-14 必填。只预检，不扣次数。除 Stage 字段外返回下表内容。

| 字段 | 类型 | 含义 |
|---|---|---|
| stageTypeName / description / background | string | 类型标签、介绍、关卡背景 |
| sceneBackground / battleBackground / enemyAvatar | string | 挑战、战斗、敌方头像资源 |
| playerName / playerAvatar | string | 昵称与默认头像资源 |
| playerFormation / enemyFormation | Fighter[] | 已保存的可用阵容和敌方单位，boss 为首个敌人 |
| formationReady / maxFormationCount | bool / int | 有可用阵容、上阵上限 6。精灵凭证须在阵中 |
| formationLevelPassed | bool | 实际出战阵容非空且每只精灵等级均达到 minLv 时为 true，英雄凭证关卡同样适用 |
| underLevelElves | object[] | 按出战顺序列出所有等级不足的精灵，无不达标精灵时为空数组 |
| underLevelElves[].unitId / name | string / string | 精灵 NFT 编号（十进制字符串）、名称。同名时按 unitId 区分 |
| underLevelElves[].lv / requiredLv | int / int | 当前等级、关卡最低等级 |
| underLevelElves[].row / col | int / int | 布阵行、列，与 playerFormation 对应，可用于标红 |
| playerPower / enemyPower | number | 双方战力。普通关 enemyPower 为本场敌方各单位倍率生效后的战力之和，recommendPower 仍为关卡推荐值 |
| maxRound / twoStarRound / threeStarRound | int | 回合上限、二星及三星的最大胜利回合 |
| firstPassed / energyCost / healPerRound | bool / number / number | 是否已通关、体力消耗 0、每回合恢复量 |
| normalMin / normalMax / normalCount | number | 普通关从闭区间内随机抽取指定数量的不同类型。相同玩家、同一关卡的详情、交易预览和建房沿用同一组类型及站位，建房成功后下次挑战重新抽取。类型不足时返回配置错误 |
| bossTypeId / bossHp / bossAtk / bossDef / bossSpd | number | 单体敌人类型、生命、攻击、防御、速度 |
| chainId / storage | number / string | 网络编号和经验存储合约地址 |
| dropRewards | array | 每项 propId、minAmount、maxAmount 为十进制字符串，dropRate 为万分比整数。仅预览 |
| canChallenge / cannotChallengeReason | bool / string | 是否允许建房、不可用原因。选择凭证后刷新 |
| challengeNft | object | 校验通过后含 nftId 字符串、lv 等级、isHero 类型 |
| dailyCount / remainingCount | number | 链上今日已用和剩余次数，-1 表示剩余不限。校验失败可能缺失 |

12-8 未选择凭证时也检查等级。空阵容提示「请先布阵」。等级不足时 canChallenge 为 false，直接展示 cannotChallengeReason，例如「关卡要求10级，以下精灵等级不足：火焰龙 #10001（8级）、火焰龙 #10002（6级）」。等级通过后仍需校验凭证，挑战按钮以 canChallenge 为准。12-0 主线建房会重新读取阵容，等级不足时通过原错误通道返回提示，不创建房间。

### 12-9 进度

无参。返回公共进度、lastPassedStageId（最近通关编号，默认 0）、walletExp（扫链钱包经验字符串）、pveItems（本地 itemId、amount 数组）、12-10 除 rewardList 外的字段及 onlineReward（同 12-12）。钱包经验可能存在扫链延迟。

### 12-10 至 12-13 挑战和在线奖励

| 指令 | Data | 返回 |
|---|---|---|
| 12-10 | {} | rewardList 每项含 stageId、stageName、remainingStageCount、status、rewards |
| 12-11 | {"stageId":5} | 领取指定关卡礼包，返回刷新后的 12-10 和 stageId、status、rewards |
| 12-12 | {} | 心跳及在线奖励列表，rewardList 每项含 rewardId、requiredSeconds、status、rewards |
| 12-13 | {"rewardId":1} | 领取对应档位，返回刷新后的 12-12 和 rewardId、status、rewards |

两个领取编号均为必填正整数。status 为 0 未达成、1 可领、2 已领。rewards 数组每项含 itemType（1 本地金币、3 本地道具）、itemId、amount，可带 icon、quality。重复领取返回失败。礼包和链上掉落分开记账。

12-10 另含 claimableCount 可领数、hasClaimableReward 红点、maxPassedStageId 最高已过关编号、nextRewardStageId 下一目标、remainingStageCount 还差关数。无目标时为 0。

12-12 每 20 秒请求一次。北京时间零点重置，间隔超过 60 秒不累计。serverTime 为毫秒时间戳，onlineSeconds 是累计秒数，nextRewardId 是首个未领档位，requiredSeconds 和 remainingSeconds 为门槛及剩余秒数，canReceive、allReceived 分别表示当前可领和全部领完。

## 战斗接口

### 12-0 创建房间

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| stageId | int32 | 关卡模式必填 | 正整数。传入后 BOSS 和等级由服务端决定，同时传 bossId、bossLv 无效 |
| nftId | string | 主线必填 | 预检所用 NFT 编号，按十进制传递 |

主线成功返回下方房间对象，先保存 roomId 和 battleId。自由挑战仅返回 roomId、boss、bossLv、stageId、chapterId、maxRound，不发放主线奖励。

### 12-1 加入阵容、12-4 查询房间

| 请求字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| roomId | int64 | 是 | 两个接口都传当前用户创建的房间编号 |

主线仅传 roomId，12-1 使用已保存的 1～6 只精灵。自由挑战可用 heroIds、elvesIds 数组。12-4 仅查询。房间保存后有效期 60 秒。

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
| bosses | Fighter[] | 敌方阵容，普通关 1～12 名，精英或 BOSS 一名。无敌人时省略 |
| players | Fighter[] | 己方阵容，主线为精灵。加入前为 [] |
| battleId / nftId | string | 战斗流水号及挑战凭证，避免 JS 整数精度损失 |
| stageName / stageType / battleBackground | string / int / string | 标题、展示类型、战斗资源 |
| playerName / playerAvatar / enemyAvatar | string | 双方展示信息 |
| playerPower / enemyPower / totalDamage | number | 双方战力、己方累计伤害 |

#### Fighter 战斗单位字段

适用于 12-0、12-1、12-4 和 12-8。以服务端实际数值驱动展示。

| 字段 | 类型 | 说明 |
|---|---|---|
| uid / unitId | string | 站位唯一键 P_1、E_1 等，以及业务编号字符串。重复模板按 uid 区分 |
| position / row / col / unitType / power | number | 位置、行列、单位类别、战力 |
| fighterId | int64 | BOSS、英雄或精灵的业务编号，对应回合事件中的攻守双方编号 |
| templateId | string | 客户端单位模板编号，保留前导零。普通关敌方使用精灵类型 ID，unitType 仍为 3，fighterId 为类型 ID。事件定位使用 uid，不能把类型 ID 当作玩家 NFT ID |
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

| serverAttr 子字段 | 对应 Fighter 字段 |
|---|---|
| hp、maxHp | hp、maxHp |
| attack | ad |
| defence | defenceGrowth |
| pierce、dodge、critical | 同名属性 |
| speed、block、curePercent | 同名属性 |

### 12-2 推进回合、12-3 重试结算、12-5 快速完成

每回合我方先攻一次，敌方若仍有存活单位则反击一次。双方各自按阵容顺序循环出手，跳过阵亡单位，始终攻击对方首个存活单位。速度不再触发连击。若我方首击击杀敌方第一只，敌方第二只可在本回合反击。任一方全灭立即结束，未结束时才处理回合恢复。12-5 使用相同规则。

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


回合另含 roundDamage、totalDamage（本回合与累计伤害）。每个事件用 attackerUid、defenderUid 和 attackerPosition、defenderPosition 定位双方。eventType=1 为攻击，cohereType 为 -1 被克制、0 普通、1 克制。eventType=2 为恢复，只读 heal、目标及更新后的血量。

### 12-201 战斗结束、12-202 到账与 12-15 查询

201 和 202 由服务端推送。12-15 传 `{"battleId":"100"}` 查询本人战斗，支持重连。按 battleId 去重，已确认状态优先。

| 字段 | 类型 | 含义 |
|---|---|---|
| battleId / nftId | string | 战斗编号、凭证 |
| roomId / stageId / chapterId | number | 房间、关卡、章节 |
| stageName / stageType | string / int | 标题和展示类型 |
| winner / round / star | int | 1 胜 2 负、结束回合、本次星级 |
| totalDamage / settleTime | number | 累计伤害、战斗结束时间 |
| chainStatus | int | -1 失败无交易，0 排队，1 已签名待确认，2 等扫链，3 已确认，4 交易回滚，5 预执行异常需人工核查 |
| txHash | string | 交易哈希，签名前可能缺失 |
| bonusExp / rewardList | string / array | 3 时展示实际钱包经验和掉落，每项 propId、amount 为字符串。未确认的空数组不代表零掉落 |
| bestStar / firstPass | int / bool | 记录进度后返回最高星级、是否首次通关 |
| unlockChapterId / currentStageId | int | 新解锁章节、当前推荐关卡，0 表示无 |
| hasClaimableReward / allCompleted | bool | 挑战奖励红点、全部完成 |
| hasNextStage / nextStageId / nextStageName | bool / int / string | 是否可进入下一关、编号、名称 |
| autoNextSeconds | int | 有下一关时为 5，否则 0。关闭弹窗取消倒计时，进入下一关需重新选凭证预检 |

战败展示提升入口。胜利且状态 0～2 时显示结算中，每 5 秒查询一次。4、5 停止轮询并保留 battleId 供排查。只有 3 推进主线。自由挑战不使用主线交易状态。

### 12-16 记录

Data 传 `{"pageNum":1}`，页码默认 1。返回 pageNum、pageSize（固定 30），records 为本人的主线战斗结果，格式同 12-15。selfServiceRecords 独立分页，含 txHash、stageId、nftId、exp（经验字符串）、block（块高），来自自助挑战日志。

## 部署与联调

1. 同链同库。已有扫链基础表、boss、pve-stage.sql、pve-stage-v2.sql 和 pve-chain.sql 时，依次执行 [pve-stage-auto-map.sql](pve-stage-auto-map.sql) 和 [pve-elf-battle.sql](pve-elf-battle.sql)，再发布管理后台及游戏服。迁移会回填已有配置，并在后续插入、更新 exp_stage 时自动补齐缺失节点。扫链写入账号需要读取 boss 及读写地图表的权限。不要在正式库执行 pve-stage-demo.sql。
   - 新建章节默认使用 map_01、scene_01、battle_01 等资源键。前七章对应原型美术，扩章时需提供对应资源。已有地图和节点保留原布局，遇到位置冲突请检查数据库警告。
   - 普通关按抽中的类型读取游戏资源页保存的 ElvesResource.default_value._battleAttr。缺少名称、属性不完整或类型重复时提示配置错误。精英及首领沿用 pve_stage_enemy 和关卡备用 boss 模板，生命、攻击、防御、速度由合约决定。自动关联不会生成经验、掉落、里程碑或在线礼包配置。
   - 精灵资源页维护基础属性，经验关卡 → 战斗与奖励维护普通关倍率。普通角色需要 scan:expStage:query 和 scan:expStage:editRate 权限。倍率范围为 1%～1000%，新关默认 100%。生命、攻击、防御、战力分别乘倍率向下取整，防御再按玩家规则乘 70% 向下取整。其余属性保持原值。
   - 初始化脚本为现有 1～13 号资源补齐属性，首次加列时将第 1～5 普通关设为 100%、120%、150%、180%、200%。重跑保留已配置属性和倍率。当前普通关抽取范围仍为 1～10，新增类型需在合约范围内才会出战。
   - 预览后若属性发生变化，建房提示重新预览，客户端重新请求 12-8 或 12-14 后再建房。已保存的房间使用原阵容快照。升级前只有类型列表的预览也需要刷新一次。
2. 扫链服务自动同步关卡战斗配置和奖励事件，无需单独配置开关。每扫描一个区块，最多额外补齐一个缺失的关卡配置。核对合约地址、最新同步块以及 exp_stage_battle、exp_stage_reward 和后台详情。历史奖励事件仍需按需回扫对应区块。
3. 发奖钱包使用 RSA-3072 + AES-256-GCM，预发布与生产均在根目录运行 `mvn clean package -DskipTests`。上传 game-starter/target 下的可执行 JAR，启动时沿用对应的 Spring 环境，例如 `java -jar game-starter-3.0.0.io.jar --spring.profiles.active=pre`。不需要钱包环境变量、额外启动脚本或外部密码文件。
   - 预发布使用 application-pre.yml 中的 pve.reward.wallet.address、encrypted-private-key 和 rsa-private-key（PKCS#8 DER 的 Base64）。contract.network 必须为 pre。无需在构建机或服务器准备密钥文件。缺少测试密钥或解密失败会停用发奖。拥有源码或含此配置的制品即可还原测试钱包，禁止复用至生产。
   - Maven 不再读取构建账户的 RSA 私钥。生产发奖仍需在运行时通过类路径提供独立密钥，详见下文。
   - 检查专用发奖账户 REWARDER_ROLE、Gas 余额、经验服务 OPERATOR_ROLE（经验存储）和 MINTER_ROLE（道具）。账户解密成功即每 5 秒轮询待处理订单，含历史订单。确认数 12。
   - 仅当 `contract.network=pre` 且链 ID 为 1320 时，发奖 Gas 单价上限为 25,000 Gwei，其他环境和链保持 50 Gwei。按节点实际报价签名，预估用量增加 20% 后不得超过 300 万 Gas，超限暂停签名并等待重试。
4. 预执行由合约检查归属、闲置、次数与奖励。确认时校验网络、合约、交易、玩家、关卡、NFT 和掉落事件。订单卡住先检查签名、RPC、链上回执和扫链进度，避免重复发奖。

## 生产钱包配置

在独立的生产构建账户下操作。使用 game-logic 测试源码中的 CreatePveWallet 主类。每个环境独立使用 RSA 密钥对和专用发奖账户，不复用预发布私钥。

1. 首次运行 `--init`，生成 RSA-3072 密钥对。请使用仅构建账户能访问的用户目录，私钥 reward-rsa.pk8 留在构建账户并安全备份，只将公钥 reward-rsa.pub 提供给钱包管理人员。已有文件不会覆盖。
2. 在支持隐藏输入的终端运行 `--encrypt prod <公钥文件路径>`，提示后输入 64 位十六进制钱包私钥，允许 0x 前缀。不在命令行参数、源码或日志中填写明文私钥。prod 必须与目标环境的 contract.network 完全一致。
3. 将工具输出的两项 `pve.reward.wallet.address`、`pve.reward.wallet.encrypted-private-key` 复制到 application-prod.yml。确认生产合约及 RPC 配置均指向生产网络。不要单独替换地址或密文。
4. 预发布可运行 `--verify <可执行JAR路径> pre` 离线核对地址。生产密钥不打入 JAR，无法仅凭 JAR 校验生产钱包。生产服务器需将独立密钥放入仅服务账户可读的类路径目录，例如 `/opt/game/keys/erunala-internal/reward-rsa.pk8`，Linux 启动示例为 `java -cp "/opt/game/keys:game-starter-3.0.0.io.jar" org.springframework.boot.loader.JarLauncher --spring.profiles.active=prod`。缺少密钥时不能签名发奖。
5. 换钱包时可继续使用原 RSA 公钥重新加密。轮换 RSA 密钥对时必须重新生成钱包密文。

加密工具每次生成随机 32 字节 AES 密钥和 12 字节 IV。使用 AES-GCM 加密钱包私钥，将版本、网络和地址作为认证数据，再用 RSA-OAEP（SHA-256，MGF1-SHA256）封装 AES 密钥。v1: 后的 Base64 依次保存封装密钥、IV、密文和 16 字节认证标签。启动时反向解密并复核地址，数据损坏或环境错配时停止发奖。
