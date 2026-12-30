# PVE 关卡布阵、挑战与退出战斗

本文覆盖本次变更涉及的五个 WebSocket 指令。沿用主指令 `cmd=12`。下文的请求示例均为示意值，除公共报文外均展示序列化前的业务对象。

## 一、页面调用顺序

| 操作 | 指令 | 前端处理 |
|---|---|---|
| 打开主线关卡（含主线 Boss） | 12-8 | 用 `playerFormation` 渲染己方，`enemyFormation` 渲染敌方。仅 `formationReady=false` 时提示去编队 |
| 点击挑战 | 12-14 | 传所选凭证。外层成功且 `canChallenge=true` 才能继续 |
| 创建房间 | 12-0 | 主线沿用预检参数。自由 Boss 从这一步开始，传 `bossId`。立即保存返回的 `roomId` |
| 加入战斗 | 12-1 | 主线只传房号，自由 Boss 另传上阵编号。以返回的 `players`、`bosses` 更新画面 |
| 确认放弃未结束的房间 | 12-17 | 返回或关闭战斗页前调用，收到匹配房号的成功回包后再清理本地房间 |

**迁移重点**　12-8 不再返回 `canChallenge`。删除详情页的 `if (!data.canChallenge)` 拦截，也不要用 14-0 的可用阵容覆盖详情。某只精灵被占用时仍显示整队，点击挑战才提示原因。正常结算已收到 12-201 时无需退出。

## 二、公共报文

### 请求头与 RequestProto

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| 消息头 cmd | int | 是 | 固定为 12 |
| 消息头 subCmd | int | 是 | 分别为 8、14、0、1、17，决定实际路由 |
| token | string | 是 | 登录令牌，服务端按登录会话确定玩家 |
| Data | string | 是 | 大写 D。对各节请求对象执行一次 JSON.stringify |
| method | int32 | 否 | 建议与 subCmd 一致，不能替代消息头 |
| id | int64 | 否 | 本次接口不使用，业务编号放入 Data |
| address | string | 否 | 无需上传，不能指定其他房主 |
| pageNum | int32 | 否 | 无分页，省略 |
| pageSize | int32 | 否 | 无分页，省略 |

发送 12-8 时的请求体示例

```json
{"token":"登录令牌","method":8,"Data":"{\"stageId\":1}"}
```

### 响应 ResponseProto

| 字段 | 类型 | 说明 |
|---|---|---|
| success | boolean | 请求处理是否成功。预检还要判断业务对象的 canChallenge |
| code | int32 | 业务处理成功为 200，本模块错误为 500 |
| msg | string | 成功提示或错误原因。success=false 时直接展示 |
| data | string | 小写 d。成功时解析一次，失败时可能为空、缺失或 null，不解析 |
| method | int32 | 当前响应的子指令，建房为 0，不能用真假值判断是否存在 |

请用能保留大整数精度的解析器处理 int64 和大额整数。NFT 编号优先使用字符串字段。可选字段缺失或为 null 时隐藏对应展示，保留合法的 0 和 false。

## 三、12-8 关卡详情与 12-14 挑战预检

### 请求 Data

| 字段 | 类型 | 12-8 | 12-14 | 说明 |
|---|---|---|---|---|
| stageId | int32 | 必填 | 必填 | 正整数，全局关卡编号，取自关卡列表 |
| nftId | string | 省略，传入也忽略 | 必填 | 十进制凭证编号。isHero=true 选英雄，否则选已上阵精灵 |

```json
{"stageId":1}
```

```json
{"stageId":1,"nftId":"153"}
```

### 两个指令共用的响应 data

12-8 按保存顺序保留站位。已转出或属性缺失时可能仅显示编号、占位名称和站位，战力计 0。12-14 重新读取整队，数据失效时可能直接返回外层错误。两次查询均不扣挑战次数。

| 字段 | 类型 | 说明 |
|---|---|---|
| stageId | int32 | 关卡业务编号，预检、建房沿用 |
| chapterId | int32 | 所属章节编号 |
| stageNo | int32 | 章内序号，例如主线 1-3 中的 3 |
| stageName | string | 关卡名称 |
| stageType | int32 | 展示类型，1 普通、2 精英、3 Boss |
| stageTypeName | string | 关卡类型中文标签 |
| status | int32 | 0 未解锁、1 已解锁、2 已通关、3 关闭或未同步。关闭时详情通常直接报错 |
| isOpen | boolean | 关卡是否开放，解锁情况另看 status |
| star | int32 | 历史最高星级，0 未通关，1～3 已通关 |
| firstPassed | boolean | 是否已经通关过，等价于 star 大于 0 |
| description | string | 关卡说明 |
| icon | string | 地图图标资源 |
| posX | int32 | 地图节点横坐标 |
| posY | int32 | 地图节点纵坐标 |
| background | string | 关卡背景资源 |
| sceneBackground | string | 挑战页背景资源 |
| battleBackground | string | 战斗页背景资源 |
| enemyAvatar | string | 敌方头像资源 |
| playerName | string | 当前玩家昵称 |
| playerAvatar | string | 玩家头像资源，当前为 avatar_default |
| recommendPower | int64 | 推荐战力，仅展示 |
| playerFormation | Fighter[] | 已保存的精灵阵容，空阵容为 [] |
| enemyFormation | Fighter[] | 本次敌方阵容，按 uid 区分单位 |
| boss | Fighter | 首个敌人的副本，不要重复渲染 |
| formationReady | boolean | 是否已保存至少一只精灵，不代表挑战资格 |
| maxFormationCount | int32 | 主线最多上阵 6 只精灵 |
| playerPower | int64 | 己方阵容战力总和 |
| enemyPower | int64 | 敌方实际战力总和，已计入普通关倍率 |
| maxRound | int32 | 最大回合数 |
| twoStarRound | int32 | 获得二星的胜利回合上限 |
| threeStarRound | int32 | 获得三星的胜利回合上限 |
| healPerRound | number | 每回合恢复量 |
| energyCost | number | 体力消耗，当前为 0 |
| isHero | boolean | true 要求英雄凭证，false 要求阵中精灵凭证。主线出战单位均为精灵 |
| minLv | number | 凭证和每只出战精灵的最低等级 |
| dailyLimit | number | 每关每个凭证每日挑战上限，0 不限 |
| expMin | number | 钱包经验奖励下限，含边界 |
| expMax | number | 钱包经验奖励上限，含边界 |
| uri | string | 关卡资源原始地址，可能为 IPFS 地址 |
| contractStageType | number | 合约类型，0 普通群体、1 单体 |
| configBlock | number | 关卡配置同步区块高度 |
| chainId | number | 链网络编号 |
| storage | string | 经验存储合约地址 |
| normalMin | number | 普通关可抽取精灵类型编号下限，含边界 |
| normalMax | number | 普通关可抽取精灵类型编号上限，含边界 |
| normalCount | number | 普通关随机敌人数量 |
| bossTypeId | number | 单体关敌人类型编号 |
| bossHp | number | 单体敌人生命值 |
| bossAtk | number | 单体敌人攻击力 |
| bossDef | number | 单体敌人防御值 |
| bossSpd | number | 单体敌人速度 |
| dropRewards | object[] | 掉落配置预览，实际奖励以结算为准 |

#### dropRewards[] 每项

| 字段 | 类型 | 说明 |
|---|---|---|
| propId | string | 道具编号，十进制字符串 |
| minAmount | string | 最少掉落数量，十进制字符串 |
| maxAmount | string | 最多掉落数量，十进制字符串 |
| dropRate | number | 掉落概率，万分比，10000 表示 100% |

### 只有 12-14 返回的预检结果

| 字段 | 类型 | 说明 |
|---|---|---|
| canChallenge | boolean | 整队、凭证、次数等校验是否通过。仅 true 时建房 |
| cannotChallengeReason | string | 不允许挑战的具体原因，通过时为空串 |
| formationLevelPassed | boolean | 阵容非空且全员达到 minLv。占用校验失败时省略 |
| underLevelElves | object[] | 按站位顺序列出等级不足的精灵。没有则为 []，未执行等级检查时省略 |
| underLevelElves[].unitId | string | 精灵 NFT 编号，关联 playerFormation[].unitId |
| underLevelElves[].name | string | 精灵显示名称 |
| underLevelElves[].lv | int | 当前等级 |
| underLevelElves[].requiredLv | number | 要求的最低等级 |
| underLevelElves[].row | int | 保存的行号，可选 |
| underLevelElves[].col | int | 保存的列号，可选 |
| challengeNft | object | 已查到的挑战凭证，前置校验失败时可缺失 |
| challengeNft.nftId | string | 凭证编号，建房沿用 |
| challengeNft.lv | number | 凭证等级 |
| challengeNft.isHero | boolean | true 英雄，false 精灵 |
| dailyCount | number | 该关卡该凭证今日链上已用次数，查询前失败时省略 |
| remainingCount | number | 今日剩余次数，-1 不限，0 已用完，查询前失败时省略 |

预检失败示例，以下仅截取 data 中与拦截有关的字段。此时外层 success 可为 true，应保留阵容并展示 cannotChallengeReason。

```json
{"formationReady":true,"canChallenge":false,"cannotChallengeReason":"精灵正在战斗中，请先退出原战斗或稍后重试"}
```

## 四、12-0 创建房间

### 请求 Data

| 字段 | 类型 | 必填条件 | 说明 |
|---|---|---|---|
| stageId | int32 | 主线必填 | 传入即走主线，忽略 bossId 和 bossLv |
| nftId | string | 主线必填 | 与预检相同的凭证编号，服务端重新校验 |
| bossId | int64 | 自由 Boss 必填 | 自由挑战的 Boss 业务编号，此模式省略 stageId |
| bossLv | int32 | 自由 Boss 可选 | 挑战等级，默认 10 |

主线示例 `{"stageId":1,"nftId":"153"}`。自由 Boss 示例 `{"bossId":1,"bossLv":10}`。

### 响应 data

主线返回第六节完整房间对象，加入前 players 为空。若预检后阵容已变化，建房可能失败，展示 msg 并刷新详情。自由 Boss 建房仅返回以下字段。

| 字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 创建的房号，用于加入和退出 |
| boss | Fighter | 自由挑战的敌人 |
| bossLv | int32 | 实际采用的挑战等级 |
| stageId | int32 | 自由挑战为 0 |
| chapterId | int32 | 自由挑战为 0 |
| maxRound | int32 | 最大回合数 |

## 五、12-1 加入战斗

### 请求 Data

| 字段 | 类型 | 必填条件 | 说明 |
|---|---|---|---|
| roomId | int64 | 必填 | 12-0 返回的本人房号 |
| heroIds | int64[] | 自由 Boss 按需 | 英雄编号数组。主线省略，非空会被拒绝 |
| elvesIds | int64[] | 自由 Boss 按需 | 精灵编号数组。主线省略，若非空则必须与后台保存的编号及顺序完全一致 |

主线示例 `{"roomId":88}`。自由 Boss 示例 `{"roomId":89,"elvesIds":[153,115]}`。自由挑战至少选一名单位，同类编号不能重复。

### 响应 data

两种模式均返回下方房间对象。主线重新读取保存的精灵，加入时整队校验并占用。失败时展示 msg，不进入战斗。放弃已创建的房间时仍应调用 12-17。

## 六、房间对象（主线 12-0、两种模式 12-1）

| 字段 | 类型 | 说明 |
|---|---|---|
| roomId | int64 | 房间编号，退出必须使用此值 |
| userId | int64 | 房主的后台用户编号 |
| battleId | string | 战斗流水号，供后续查询结算，不能替代 roomId |
| nftId | string | 主线挑战凭证编号，自由模式不使用 |
| chapterId | int32 | 章节编号，自由模式为 0 |
| stageId | int32 | 关卡编号，自由模式为 0 |
| stageName | string | 关卡标题，自由模式可缺失 |
| stageType | int32 | 主线类型，1 普通、2 精英、3 Boss，自由模式不使用 |
| battleBackground | string | 战斗背景资源，可缺失 |
| playerName | string | 房主昵称，可缺失 |
| playerAvatar | string | 玩家头像资源，当前为 avatar_default |
| enemyAvatar | string | 敌方头像资源，可缺失 |
| playerPower | int64 | 当前已加入单位战力之和，加入前为 0 |
| enemyPower | int64 | 房间敌方战力之和 |
| totalDamage | int64 | 玩家累计造成的伤害 |
| roundNumber | int32 | 已推进回合，初始 0 |
| maxRound | int32 | 最大回合数 |
| settled | boolean | 是否已经结算，最终结果以 12-201 为准 |
| winner | int32 | 0 未决、1 玩家胜、2 敌方胜 |
| boss | Fighter | 首个敌人的副本，无敌人时省略 |
| bosses | Fighter[] | 房间敌方单位列表，无敌人时省略 |
| players | Fighter[] | 房间己方单位列表，加入前为 []，加入后按该数组渲染 |

## 七、Fighter 单位对象

适用于 playerFormation、enemyFormation、boss、bosses、players。房间中的数组名称与详情不同。可选字段缺失时不要把其他单位的资源或站位套用过来。

| 字段 | 类型 | 说明 |
|---|---|---|
| uid | string | 单场单位标识，例如 P_1、E_1，用于关联回合事件 |
| unitId | string | fighterId 的十进制字符串，优先用来匹配业务编号 |
| fighterId | int64 | 英雄、精灵或敌人编号，普通关敌人使用类型编号 |
| templateId | string | 单位模型模板编号，可缺失，保留前导零 |
| position | int | 阵营内位置序号，从 1 开始 |
| row | int | 布阵行号，保存的玩家站位为 1～3，可缺失 |
| col | int | 布阵列号，保存的玩家站位为 1～3，可缺失 |
| unitType | int | 1 英雄、2 玩家精灵、3 敌人 |
| power | int64 | 单位战力 |
| name | string | 单位显示名称 |
| lv | int | 单位等级 |
| star | int | 单位星级，区别于关卡通关星级 |
| attr | int | 五行下标，0 金、1 木、2 水、3 火、4 土，-1 无克制 |
| voca | int | 职业编号，精灵当前为 0 |
| hp | int64 | 当前生命值 |
| maxHp | int64 | 最大生命值 |
| ad | int64 | 攻击力 |
| defenceGrowth | int64 | 实际防御值 |
| dodge | int64 | 闪避值 |
| pierce | int64 | 穿透值 |
| critical | int64 | 暴击值 |
| speed | int64 | 速度 |
| block | int64 | 格挡值，0 有效 |
| curePercent | int64 | 治疗比例属性，0 有效 |
| serverAttr | object | 战斗组件使用的属性副本，不要与顶层属性相加 |
| serverAttr.hp | int64 | 当前生命值，对应 hp |
| serverAttr.maxHp | int64 | 最大生命值，对应 maxHp |
| serverAttr.attack | int64 | 攻击力，对应 ad |
| serverAttr.defence | int64 | 防御值，对应 defenceGrowth |
| serverAttr.pierce | int64 | 穿透值，对应 pierce |
| serverAttr.dodge | int64 | 闪避值，对应 dodge |
| serverAttr.critical | int64 | 暴击值，对应 critical |
| serverAttr.speed | int64 | 速度，对应 speed |
| serverAttr.block | int64 | 格挡值，对应 block |
| serverAttr.curePercent | int64 | 治疗比例属性，对应 curePercent |

## 八、12-17 主动退出战斗（新增）

适用于主线和自由 Boss。建房后尚未加入也可以退出。确认放弃后停止发送回合和跳过请求，再发退出，避免同一房间并发操作。

| 方向 | 字段 | 类型 | 说明 |
|---|---|---|---|
| 请求 Data | roomId | int64 | 必填，正整数，也可传十进制字符串。取自当前房间 |
| 成功响应 data | roomId | int64 | 已处理的房号。仅与当前房号相同时清理本地战斗状态 |

请求体示例

```json
{"token":"登录令牌","method":17,"Data":"{\"roomId\":88}"}
```

成功回包示例

```json
{"success":true,"code":200,"msg":"成功","method":17,"data":"{\"roomId\":88}"}
```

失败回包示例

```json
{"success":false,"code":500,"msg":"房间忙，请重试","method":17}
```

| 情况 | 处理方式 |
|---|---|
| 正常放弃 | 后台关闭房间，释放本人该房间的精灵锁，不结算、不发奖。返回关卡页重新请求 12-8 |
| 重复退出或房间已过期 | 服务端仍清理本人该房间的残留锁，可按成功处理 |
| 房间忙、网络超时或退出失败 | 保留房号，用原 roomId 重试。不要拿新房号重试旧请求 |
| 无权操作该房间 | 终止重试，核对当前登录账号与房号 |
| 战斗已结束，请先结算 | 保留房间，调用 12-3 结算并等待 12-201 |
| 断线或强退，未发送退出 | 房间保存后有效期 60 秒，精灵锁最后续期后约 90 秒过期。重连后若确认放弃且保留了房号，可补发 12-17 |

继续战斗、回合推送与奖励结算见[完整 PVE 关卡协议](./17-PVE关卡前端对接.md)。
