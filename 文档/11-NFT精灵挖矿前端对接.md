# NFT 精灵挖矿前端对接

默认使用 MiningService。**先查 10-11，用户选中套餐后，从返回项取字符串 miningId，放入 RequestProto.Data。** 服务端不再指定默认编号。切换套餐时重建钱包适配器实例，停止旧轮询，丢弃与当前 miningId 不匹配的响应。切换账户或网络后重新拉取列表。

| 子命令 | 套餐模式的 Data 内容 |
| --- | --- |
| 10-11 套餐列表、10-13 冷却 | 可省略或传 `{}` |
| 10-4、10-5、10-6、10-7、10-9、10-10、10-12 | `{"miningId":"4"}` |
| 10-8 回执 | `{"miningId":"4","txHash":"0x..."}`，使用发起交易时的套餐 |
| 10-14 按类型查询冷却 | `{"nftType":2,"tokenIds":["17"]}` |

miningId 是套餐编号，stakingId 是单笔仓位编号，tokenId 是 NFT 编号。poolId 只是展示配置编号，多个套餐可共用。缺少必填 miningId、编号为零、不是正整数或没有对应 NFT 套餐时返回 400。10-11 的 list 用于新增质押，exitOnlyList 用于管理已关闭套餐中的持仓。关闭后仍可查询、领取和解押。

公共池保留独立入口。10-4 至 10-13 每次显式传 `{"contractKey":"MiningPool"}`，不得混传 miningId。仅公共池详情另传 poolId，回执另传 txHash。公共池适配器用 `createElvesMining(ethers, signer, request, {contractKey:"MiningPool"})`，批量质押调用 `stakeBatch(poolId, ids, onHash)`。

| 字段或操作 | MiningService 套餐 | MiningPool 公共池 |
| --- | --- | --- |
| 10-10 | poolAddress 为服务合约，另有 storageAddress 和字符串 miningId | poolAddress 为公共池 |
| 10-4 未质押时收益 | 按套餐和当前等级倍率估算 | 合约按加入后的算力占比预估 |
| 10-5、10-12 | tokenId 是 NFT 编号，stakingId 是独立仓位编号，重新质押后需刷新 | stakingId 与 tokenId 相同 |
| power | 收益倍率，100 为一倍 | 实际挖矿算力 |
| 质押 | stakeNft(miningId, tokenIds, 2) | stake 或 stakeBatch |
| 领取 | claimReward(stakingId) | claimReward(tokenId) |
| 解押 | unstakeNft(stakingId) 或 unstakeNftBatch(stakingIds) | unstake 或 unstakeBatch，传 NFT 编号 |

**套餐的 expectedHourlyReward 为理论时收益**，不含平方根衰减或奖励池预算。单只 NFT 的公式为 `amount × power × 3600 ÷ datetime ÷ 100`，datetime 按秒。100 ERA、86400 秒、倍率 150 对应 `"6.2500"` ERA/时。等级倍率未设置按 100 计算，等级或 RPC 数据缺失显示「--」。已质押直接读取 MiningService.hourlyReward(stakingId)，其他玩家质押不改变该理论值。公共池仍按全池份额预估，已含衰减。实际可领看 pendingAmount，到账看领取事件。

10-0 的 amountText 为套餐原始金额字符串，避免 JS 大整数精度丢失。10-1 的有效仓位也返回 expectedHourlyReward。10-4 至 10-13 按请求选择合约，套餐持仓按 miningId 和精灵类型筛选，支持 v6 单 NFT 仓位。本文后续未注明模式的旧钱包合约示例按 MiningPool 展示，配套适配器已支持两种模式。

**10-5 展示单只精灵待领取，10-12 展示精灵待领取合计。** 10-6 和 10-7 的待领取仅统计所选套餐中的精灵，与 10-12 口径相同，勿重复相加。公共池的 10-6 和 10-7 仍按整个公共池钱包汇总。

## 1. 页面与接口

| 用户操作 | 调用 | 前端处理 |
| --- | --- | --- |
| 首次进入 | 10-11 | 展示可选套餐和只允许退出的套餐 |
| 点击矿池 | 10-10、10-12 | 用选中的 miningId 校验钱包配置并查询详情 |
| 冷却中 | 10-13 | 只读卡片，到期刷新冷却和空闲列表 |
| 选择精灵 | 10-4 | 仅返回服务端判定可质押的精灵，持仓查 10-5 |
| 放入挖矿 | 钱包授权 → 钱包质押 → 10-8 | 成功后刷新 10-4、10-5、10-7 |
| 查看挖矿中 | 10-5 | 按开始时间倒序展示精灵和算力 |
| 页面停留 | 10-6 | 建议每 15 秒刷新一次，页面隐藏后停止，避免重叠请求 |
| 领取或退出 | 钱包交易 → 10-8 | 核对事件，刷新持仓、背包和汇总 |
| 查看流水 | 10-9 | 分开展示精灵操作记录和钱包领取记录 |

## 2. 请求与回包

### 2.1 路由和 RequestProto 请求字段

| 字段 | 类型 | 必填 | 含义、取值与默认行为 |
| --- | --- | --- | --- |
| cmd | 整数 | 是 | 协议头主命令，固定 10，不放进 RequestProto |
| subCmd | 整数 | 是 | 协议头子命令，4 至 13 为新矿池，14 为老矿池冷却 |
| id | int64 | 否 | 这些接口均不读取，省略即可，不填 NFT 编号 |
| token | string | 是 | 当前登录会话令牌。所有请求都要传，失效后重新登录 |
| address | string | 否 | 服务端用令牌中的钱包地址覆盖并转小写，传此字段不能查询其他钱包 |
| Data | string | 见文首 | 首字母大写，传 JSON 字符串。10-4 至 10-13 最长 512 字符 |
| pageNum | int32 | 否 | 仅 10-4、10-5、10-9、10-13 使用。页码从 1 开始，省略或小于 1 按 1 |
| pageSize | int32 | 否 | 仅上述分页接口使用。每页条数，省略或非正数按 20，大于 50 按 50 |
| method | int32 | 否 | 可填 subCmd，省略不影响路由。服务端按协议头选择接口 |

### 2.2 ResponseProto 响应字段

| 字段 | 类型 | 返回条件 | 含义与处理 |
| --- | --- | --- | --- |
| success | bool | 每次 | true 表示业务查询成功。false 时处理 code 和 msg，停止解析 data |
| code | int32 | 每次 | 200 成功，400 参数无效，503 挖矿数据暂不可用。登录校验失败按项目统一鉴权处理 |
| msg | string | 每次 | 成功为「成功」，失败为原因，例如「交易哈希无效」。不要依赖文案做逻辑判断 |
| data | string | 每次 | 小写。成功时为 JSON 对象序列化后的字符串，失败时为空串。仅对成功响应执行一次 JSON.parse |
| method | int32 | 每次 | 实际处理的子命令，如 10-8 返回 8，与请求体 method 是否填写无关 |

以下是 10-8 查询尚未打包交易时的完整请求和响应，示例哈希仅用于说明编码。外层 success 为 true，交易仍在等待。

```json
{
  "token": "示例会话令牌",
  "Data": "{\"txHash\":\"0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\"}",
  "method": 8
}
```

```json
{
  "success": true,
  "code": 200,
  "msg": "成功",
  "data": "{\"chainId\":1320,\"poolAddress\":\"0x2222222222222222222222222222222222222222\",\"nftType\":2,\"status\":\"PENDING\"}",
  "method": 8
}
```

### 2.3 所有成功响应的公共业务字段

第 3 节中每个接口的完整返回由下表和接口自己的字段表组成。字段路径以解析后的 data 对象为起点，`list[].tokenId` 表示 list 数组每一项的 tokenId。「可空」包括值为 null 或序列化时被省略。数组无记录时返回 []。表中整数表示 JSON number，整数字符串和金额字符串均为十进制 string。

| 字段 | 类型 | 返回条件 | 含义与取值 |
| --- | --- | --- | --- |
| chainId | 整数 | 必返 | 当前配置网络的链 ID，测试网示例 1320。与钱包网络核对 |
| poolAddress | string | 必返 | 当前挖矿合约地址，0x 加 40 位十六进制字符。是授权对象和挖矿交易目标 |
| serverTime | 整数 | 必返 | 服务端 Unix 秒，供倒计时和时长计算 |
| nftType | 整数 | 必返 | 精灵集合类型，固定 2，调用 stake 的第二个参数。不是稀有度 |

### 2.4 Cocos 请求适配与分页

使用项目已有的 RequestProto 和 ResponseProto。路由由消息头设置，例如 10-8 表示 cmd=10、subCmd=8。每次传登录 token，服务端从令牌读取钱包地址。切换钱包或网络后清空旧页面和轮询，重新登录并获取配置。

**请求字段是大写 `Data`，响应字段是小写 `data`。** [钱包模块](./mining/ElvesMining.mjs) 传给请求适配器的参数名是小写 `data`，下面在编码前映射一次。套餐模式 10-8 需要包含 miningId 和 txHash 的 JSON 字符串，直接传裸哈希会失败。

```js
import { createElvesMining } from "./mining/ElvesMining.mjs";

// sendProto 用项目已有的 ioGame 请求函数替换，返回解码后的 ResponseProto。
// getToken 从当前登录会话读取。不要把 token 写入日志。
async function request(cmd, subCmd, { data = "{}", pageNum = 1, pageSize = 20 } = {}) {
  const res = await sendProto(cmd, subCmd, {
    token: getToken(), Data: data, pageNum, pageSize, method: subCmd
  });
  if (!res.success) throw new Error(res.msg || `请求失败 ${res.code}`);
  return JSON.parse(res.data);
}

const home = createElvesMining(ethers, signer, request);
const { list, exitOnlyList } = await home.plans();
// selectPlan 为页面的套餐选择逻辑。两个列表都为空时显示空态。
const selected = await selectPlan(list, exitOnlyList);
const mining = home.forPlan(selected.miningId);
const config = await mining.config();
const detail = await mining.detail();
const bag = await mining.inventory(1, 20);
const overview = await mining.summary();
```

分页参数放在 RequestProto 外层。pageNum 从 1 开始，pageSize 默认 20，最大 50。10-4、10-5、10-9、10-13 支持分页。以下是编码前的请求示例。

```js
const miningId = selected.miningId;
const Data = JSON.stringify({ miningId });
const page = { token, Data, pageNum: 1, pageSize: 20 }; // 10-4、10-5、10-9
const simple = { token, Data }; // 10-6、10-7、10-10、10-12
const check = { token, Data: JSON.stringify({ miningId, txHash }) }; // 10-8
const coolingPage = { token, pageNum: 1, pageSize: 20 }; // 10-13
```

外层成功时 code 为 200，method 等于子命令。失败时先处理 msg，勿解析空 data。400 表示参数错误，503 表示服务或链上数据暂不可用。会话失效时走项目登录流程。**接口请求成功不代表交易成功**，10-8 需另看业务 status。

## 3. 十个接口的请求与业务返回

以下展示 JSON.parse(res.data) 后的示例。地址、编号、金额及时间均为演示数据。所有接口都含 chainId、poolAddress、nftType，除 10-10 外示例可省略公共字段和 miningId。地址必须动态读取。

### 10-10 获取合约配置 · queryMiningContractInfo

**请求**　主命令 10，子命令 10。必传 `token` 和含 miningId 的 Data，无分页。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `nftAddress` | string | 必返 | 精灵 ERC-721 合约地址，0x 加 40 位十六进制字符，调用 ownerOf 和 approve 的目标 |
| `owner` | string | 必返 | 当前令牌绑定的钱包地址，小写 0x 加 40 位十六进制字符，须与签名钱包一致 |
| `canStake` | boolean | 必返 | true 表示集合匹配且矿池未暂停。配置不匹配、暂停或链上检查失败均为 false，不代表单只精灵的可用性 |

```json
{
  "chainId": 1320, "contractKey":"MiningService", "miningId":"4", "open":true,
  "storageAddress":"0x4444444444444444444444444444444444444444",
  "owner": "0x1111111111111111111111111111111111111111",
  "poolAddress": "0x2222222222222222222222222222222222222222",
  "nftAddress": "0x3333333333333333333333333333333333333333",
  "nftType": 2,
  "canStake": true
}
```

核对钱包 chainId 和 owner。nftAddress 是精灵 ERC-721 合约，poolAddress 是授权对象和挖矿交易目标。nftType 为 2。canStake 表示矿池未暂停且集合地址匹配，仅控制新增质押。为 false 时仍可查看记录，不要据此隐藏已有持仓。

### 精灵卡片共用字段

10-4、10-5、10-12 的 elvesList 和 10-13 均补充 level（等级）、star（星级）、attr（属性编号），整数可空，未同步时隐藏对应标识。10-4、10-5 和详情持仓还返回 expectedHourlyReward（ERA/时，十进制字符串，向下截断到四位小数，公共池缓存 15 秒）。缺失或 null 显示「--」，不能用时长乘预估值推算实际收益。

### 10-4 精灵背包 · queryAvailableElves

**请求**　主命令 10，子命令 4。必传 `token`，选传 `pageNum`、`pageSize`，默认第 1 页、每页 20 条。Data 传所选 miningId。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `total` | 整数 | 必返 | 服务端过滤后的可选精灵总数，矿池暂停时为 0 |
| `list` | 对象数组 | 必返 | 当前页精灵，按精灵 NFT 编号 倒序 |
| `list[].tokenId` | string | 必返 | 精灵 NFT 链上编号，十进制整数字符串，作为钱包操作参数 |
| `list[].name` | string | 可空 | 精灵名称，缺失时显示「精灵 #编号」 |
| `list[].image` | string | 可空 | 精灵图片资源标识或路径，由客户端资源加载器解析，缺失时用占位图 |
| `list[].rarityTier` | 整数 | 可空 | 稀有度等级原值，按客户端精灵配置映射，缺失时不显示等级 |
| `list[].wear` | 整数 | 可空 | 0 已佩戴，1 未佩戴。只有 1 通过空闲检查 |
| `list[].miningStatus` | 整数 | 必返 | 固定为 0，已挖矿的精灵请查 10-5 |
| `list[].canStake` | boolean | 必返 | 仅返回 true，签名前仍需确认链上状态 |
| `list[].reason` | string | 必返 | 保留兼容字段，值为空字符串 |

调用 `mining.inventory(1, 20)`。矿池隐藏、暂停或达到容量上限时返回空列表。服务端先排除挖矿、挖矿冷却、布阵、战斗、繁殖、上架、驻守和其他占用，再分页。

```json
{
  "total": 1,
  "list": [
    {"tokenId":"1001","name":"火焰精灵","image":"1001.png","rarityTier":5,"wear":1,"miningStatus":0,"canStake":true,"reason":""}
  ]
}
```

候选项的 miningStatus 为 0，wear 为 1。签名前还要核对链上 ownerOf。编号从接口取字符串，禁止转 Number。

### 10-5 挖矿中 · queryMyElvesMining

**请求**　主命令 10，子命令 5。必传 `token`，选传 `pageNum`、`pageSize`，默认第 1 页、每页 20 条。Data 传所选 miningId。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `total` | 整数 | 必返 | 当前钱包在该矿池正在质押的精灵总数，不含其他 NFT 类型 |
| `list` | 对象数组 | 必返 | 当前页持仓，按 startTime 倒序 |
| `list[].tokenId` | string | 必返 | 精灵 NFT 编号，用于资产展示和回执核对 |
| `list[].stakingId` | string | 必返 | 套餐用独立仓位编号，公共池与 tokenId 相同。领取、解押时直接传字符串，勿转 Number |
| `list[].status` | 整数 | 必返 | 固定 2，表示挖矿中。此处不使用背包字段 miningStatus |
| `list[].startTime` | string | 必返 | 开始质押的 Unix 秒整数字符串，转日期时乘 1000 |
| `list[].pendingAmount` | string | 可空 | 单只精灵当前待领取 ERA，保留完整精度，缺失显示「--」 |
| `list[].pendingRawAmount` | string | 可空 | pendingReward(uint256) 原始整数，精度查询失败时仍可能有值 |
| `list[].lastClaimTime` | string | 必返 | 最近领取的 Unix 秒整数字符串，"0" 时显示「暂无」 |
| `list[].power` | string | 必返 | 本只精灵的链上算力，十进制整数字符串，不按代币精度换算 |
| `list[].name` | string | 可空 | 精灵名称，元数据缺失时用 tokenId 作为标题 |
| `list[].image` | string | 可空 | 图片资源标识或路径，未同步时用占位图 |
| `list[].rarityTier` | 整数 | 可空 | 精灵稀有度等级原值，未同步时隐藏等级 |

调用 `mining.positions(1, 20)`。套餐用 getUserStakingIds 和 getStaking，公共池用 getUserStakes 和 stakes 查询当前钱包的持仓，服务端筛选精灵并补充展示信息。

```json
{
  "total": 1,
  "list": [
    {"tokenId":"1002","stakingId":"1002","status":2,"startTime":"1797300000","lastClaimTime":"0","power":"120","pendingAmount":"10.25","pendingRawAmount":"10250000000000000000","name":"水晶精灵","image":"1002.png","rarityTier":4}
  ]
}
```

startTime、lastClaimTime 是 Unix 秒字符串。用 `new Date(Number(item.startTime) * 1000)` 显示本地时间，lastClaimTime 为 "0" 时显示「暂无」。power 是该精灵算力。元数据未同步时可能缺少名称、图片、稀有度，保留卡片并显示「精灵 #编号」。10-4 和 10-5 用 total 判断是否还有下一页。

### 10-6 实时待领取 · queryMiningPendingReward

**请求**　主命令 10，子命令 6。必传 `token` 和含 miningId 的 Data，无分页。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `scope` | string | 必返 | 套餐为 ELVES_MINING_PLAN（当前套餐精灵），公共池为 WALLET_MINING_POOL |
| `status` | string | 必返 | OK 表示成功读取待领取原始值，UNAVAILABLE 表示查询失败。OK 不保证精度可用 |
| `symbol` | string | 必返 | 奖励币显示符号，当前固定 ERA |
| `tokenAddress` | string | 可空 | 奖励代币合约地址，正常为 0x 加 40 位十六进制字符。读取失败时可空，不用于质押授权 |
| `decimals` | 整数 | 可空 | 代币小数位数，链上 uint8，通常为 18。未知时禁止默认按 18 换算 |
| `rawAmount` | string | 仅 OK | 待领取原始金额，代币最小单位整数字符串，"0" 表示确实为零 |
| `pendingAmount` | string | OK 且精度可用 | 已换算的待领取金额，单位为 symbol，十进制字符串。精度未知时可空，UNAVAILABLE 时不返回 |

调用 `mining.pending()`。合约方法为 `getUserPendingRewards(owner)`。

```json
{
  "scope":"ELVES_MINING_PLAN",
  "status":"OK",
  "symbol":"ERA",
  "tokenAddress":"0x4444444444444444444444444444444444444444",
  "decimals":18,
  "rawAmount":"28560000000000000000",
  "pendingAmount":"28.56"
}
```

pendingAmount 已换算，直接显示「28.56 ERA」。rawAmount 是最小单位整数字符串，仅在需要时用 ethers.formatUnits(rawAmount, decimals) 换算一次。精度未知时显示「—」。status 为 UNAVAILABLE 时可能没有金额字段，保留上次成功值并提示刷新失败。只有明确返回 "0" 才显示零。

### 10-7 挖矿汇总 · queryMiningSummary

**请求**　主命令 10，子命令 7。必传 `token` 和含 miningId 的 Data，无分页。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `scope` | string | 必返 | 套餐为 ELVES_MINING_PLAN（当前套餐精灵），公共池为 WALLET_MINING_POOL |
| `status` | string | 必返 | OK 表示成功读取待领取原始值，UNAVAILABLE 表示查询失败。OK 不保证精度可用 |
| `symbol` | string | 必返 | 奖励币显示符号，当前固定 ERA |
| `tokenAddress` | string | 可空 | 奖励代币合约地址，正常为 0x 加 40 位十六进制字符。读取失败时可空，不用于质押授权 |
| `decimals` | 整数 | 可空 | 代币小数位数，链上 uint8，通常为 18。未知时禁止默认按 18 换算 |
| `rawAmount` | string | 仅 OK | 待领取原始金额，代币最小单位整数字符串，"0" 表示确实为零 |
| `pendingAmount` | string | OK 且精度可用 | 已换算的待领取金额，单位为 symbol，十进制字符串。精度未知时可空，UNAVAILABLE 时不返回 |
| `stakingCount` | 整数 | 必返 | 当前钱包在该矿池质押的精灵总只数，空仓为 0 |
| `power` | string | 必返 | 当前全部质押精灵的算力之和，整数字符串，空仓为 "0" |
| `claimedRaw` | string | 必返 | 扫链已记录的累计领取额，代币最小单位整数字符串，无记录为 "0"。不受待领取查询状态影响 |
| `claimedAmount` | string | 精度可用 | 已换算的累计领取金额，单位为 symbol，十进制字符串。精度未知时可空 |

调用 `mining.summary()`。首次进入可直接使用本接口的待领取金额，无需同时请求 10-6。

```json
{
  "stakingCount":1,"power":"120",
  "scope":"ELVES_MINING_PLAN","status":"OK",
  "symbol":"ERA","tokenAddress":"0x4444444444444444444444444444444444444444","decimals":18,
  "rawAmount":"28560000000000000000","pendingAmount":"28.56",
  "claimedRaw":"100000000000000000000","claimedAmount":"100"
}
```

stakingCount 和 power 是精灵数量及总算力。claimedAmount 是该钱包在矿池累计已领取的金额，来自扫链记录。领取后待领取金额可能先变化，已领取金额稍后更新。不要用两次查询差值推算本次到账。

### 10-8 核验挖矿交易 · queryMiningTxResult

**请求**　主命令 10，子命令 8。必传 `token` 和 `Data`。`Data` 内仅含下表字段，不传分页。示例见 2.2 节。

| JSON 路径 | 类型 | 必填 | 含义与校验 |
| --- | --- | --- | --- |
| `Data.miningId` | string | 套餐必传 | 交易发起时选中的套餐编号 |
| `Data.txHash` | string | 是 | 钱包发送质押、领取或退出交易后返回的完整哈希，格式为 `0x` 加 64 位十六进制字符。先构造 `{ miningId, txHash }` 再用 JSON.stringify 序列化为 Data |

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `status` | string | 必返 | 交易核验结果，枚举和处理方式见下方状态表 |
| `events` | 对象数组 | 仅 SUCCESS | 匹配矿池和当前钱包的事件，至少一条，其他状态不返回该字段 |
| `events[].action` | string | 每个事件 | 大写 STAKE 质押、CLAIM 领取、UNSTAKE 退出 |
| `events[].tokenId` | string | STAKE、公共池 UNSTAKE | 事件中的 NFT 编号，十进制整数字符串。CLAIM 不含该字段 |
| `events[].stakingId` | string | 套餐 STAKE、UNSTAKE | 真实仓位编号 |
| `events[].power` | string | 仅公共池 STAKE | 本次质押的算力，十进制整数字符串 |
| `events[].rawAmount` | string | 仅 CLAIM | 本次领取金额，代币最小单位整数字符串，使用 10-6 或 10-7 的 decimals 换算 |

调用 `mining.receipt(txHash)`。txHash 必须是 0x 加 64 位十六进制字符。适配器自动补上所选 miningId，ERC-721 授权回执由钱包等待。下面示例为退出时同时领取收益。

```json
{
  "status":"SUCCESS",
  "events":[
    {"action":"CLAIM","rawAmount":"1500000000000000000"},
    {"action":"UNSTAKE","tokenId":"1002"}
  ]
}
```

| status | 页面处理 |
| --- | --- |
| SUCCESS | 遍历 events 核对目标操作，不能只取第一条 |
| PENDING | 已在等待打包，保持按钮锁定 |
| UNKNOWN | 节点暂无法确认，保留哈希，稍后重查 |
| FAILED | 交易执行失败，提示用户查看钱包详情 |
| MISMATCH | 回执未匹配本钱包的预期矿池事件，提示核对网络、账户和交易 |

套餐 STAKE 返回 tokenId 和 stakingId，UNSTAKE 只返回 stakingId，CLAIM 返回 rewardId 和 rawAmount。rewardId 不能用作 stakingId。10-9 的套餐流水按 miningId 查询，可能含同套餐其他 NFT 类型。

公共池质押事件格式为 `{"action":"STAKE","tokenId":"1002","power":"120"}`。质押和退出均核对 tokenId。CLAIM 事件没有 tokenId，需结合发起交易时保存的哈希和操作记录。领取金额按 10-6 或 10-7 的 decimals 换算。退出事件不返回 NFT 类型。

### 10-9 历史流水 · queryMiningHistory

**请求**　主命令 10，子命令 9。必传 `token`，选传 `pageNum`、`pageSize`，默认第 1 页、每页 20 条。Data 传所选 miningId。

**返回**　含第 2.3 节的公共字段及下表字段。

| 字段路径 | 类型 | 返回条件 | 含义、单位与处理 |
| --- | --- | --- | --- |
| `list` | 对象数组 | 必返 | 当前页精灵质押和退出事件，按区块高度、记录 ID 倒序 |
| `list[].txHash` | string | 每条记录 | 操作交易哈希，0x 加 64 位十六进制字符，同一交易可能对应多条事件 |
| `list[].tokenId` | string | 每条记录 | 本次操作的精灵 NFT 编号，十进制整数字符串 |
| `list[].action` | string | 每条记录 | 小写 stake 表示质押，unstake 表示退出，与 10-8 的大写枚举区分 |
| `list[].power` | string | 可空 | 质押时的算力整数字符串，退出事件无算力时显示「—」 |
| `list[].recordedAt` | 整数 | 每条记录 | 操作事件的扫链入库时间，Unix 秒，数值类型 |
| `claims` | 对象数组 | 必返 | 当前钱包在所选套餐或公共池的领取流水，按区块高度、记录 ID 倒序 |
| `claims[].txHash` | string | 每条记录 | 领取交易哈希，0x 加 64 位十六进制字符，可能与退出交易相同 |
| `claims[].rawAmount` | string | 每条记录 | 该条领取事件的代币最小单位整数字符串，用 10-6 或 10-7 的 decimals 换算 |
| `claims[].recordedAt` | 整数 | 每条记录 | 领取事件的扫链入库时间，Unix 秒，数值类型 |

调用 `mining.history(1, 20)`。示例哈希为展示缩写，不能用于 10-8。

```json
{
  "list":[
    {"txHash":"0xabc…123","tokenId":"1002","action":"unstake","power":null,"recordedAt":1797400000},
    {"txHash":"0xdef…456","tokenId":"1002","action":"stake","power":"120","recordedAt":1797300000}
  ],
  "claims":[
    {"txHash":"0xabc…123","rawAmount":"1500000000000000000","recordedAt":1797400000}
  ]
}
```

套餐 list 是所选套餐的 NFT 操作历史，action 为小写 stake 或 unstake。claims 是该钱包在所选套餐的领取记录，不含 tokenId。recordedAt 是扫链入库时间，单位为秒。两个数组使用同一组分页参数分别取页，无 total。分 Tab 时各自维护页码并只取对应数组。合并展示时两个数组都不足 pageSize 才停止翻页。交易成功后历史可能延迟，勿据此重复发交易。

### 10-11 矿池首页 · queryMiningPoolList

仅传登录 token。list 按 miningId 升序返回开放的 ERA NFT 套餐。amount 是按 ERA 精度换算的每周期金额，amountRaw 是最小单位字符串，dateTime 是周期秒数。关闭或隐藏的套餐仅在当前用户有精灵持仓时出现在 exitOnlyList。以下示例省略链、地址、NFT 类型等公共字段，资源名和数值仅作示例。

```json
{
  "serverTime": 1800000000,
  "list": [{
    "miningId":"4", "open":true, "poolId":7, "poolName":"精灵矿池 #4", "poolIcon":"mine_red",
    "amount":"1", "amountRaw":"1000000000000000000", "dateTime":3600,
    "mining": true, "miningCount": 1, "maxElves": 6,
    "rewardTokens": [{"symbol":"ERA","icon":"era","minHourlyReward":null,"maxHourlyReward":null}]
  }],
  "exitOnlyList": []
}
```

按 list 顺序绘制矿池。mining 为 true 时展示「挖矿中 · miningCount 只精灵」。图标和横幅为空用客户端默认资源。rewardTokens 是展示配置，区间是每小时产出说明，两端都有值才显示。

### 10-12 矿池详情 · queryMiningPoolDetail

传 token 和 `Data: JSON.stringify({miningId: selected.miningId})`。关闭套餐返回 open=false、maxStakeCount=0，可继续管理持仓。

```json
{
  "serverTime":1800000000, "miningId":"4", "open":true, "poolId":7, "poolName":"精灵矿池 #4",
  "poolIcon":"mine_red", "poolBanner":"banner", "mining":true,
  "miningCount":1, "maxElves":6, "maxBatch":20, "maxStakeCount":5, "cooldownSeconds":86400,
  "description":"收益随精灵变化，停挖后进入挖矿冷却期。",
  "rewardTokens":[{"symbol":"ERA","icon":"era","minHourlyReward":null,"maxHourlyReward":null,
                   "expectedHourlyReward":"12.3400","pendingAmount":"10.25","pendingRawAmount":"10250000000000000000"}],
  "elvesList":[{"tokenId":"42","stakingId":"42","status":2,"name":"火焰精灵","image":"42.png",
                "level":60,"star":5,"attr":1,"startTime":"1799926800","lastClaimTime":"0",
                "power":"100","expectedHourlyReward":"12.3400","pendingAmount":"10.25","pendingRawAmount":"10250000000000000000"}]
}
```

- elvesList 返回全部精灵持仓，字段同 10-5。用 `Math.max(0, serverTime - Number(startTime))` 计算已挖秒数。空池显示 description 和 cooldownSeconds，满池禁用添加。10-10 的 canStake 仅表示合约可用，选取前仍查 10-4。
- ERA 预计时收益为各精灵展示值之和，空池为 "0.0000"，任一预估缺失时为 null。其他币种的预估和待领均为 null。隐藏未接入的双币结算。
- rewardTokens 中 ERA 的 pendingAmount、pendingRawAmount 分别汇总全部在挖精灵的对应值，空池返回字符串 "0"，任一项缺失则对应合计为 null。单只待领已包含衰减，不再乘时长。详情可见时每 15 秒刷新 10-12，收获后经 10-8 核验再刷新。当前套餐精灵待领可单独查 10-6。
- `elvesList[].stakingId` 必返，含义同 10-5。领取用 `mining.claim(item.stakingId)`，解押用 `mining.unstake(item.stakingId)` 或批量方法。隐藏矿池仍允许通过 10-5 管理已有持仓。

### 10-13 冷却中的精灵 · queryCoolingElves

只传登录 token 和分页，不传 miningId，按 NFT 编号倒序分页。三个标签分别调用 10-4、10-5、10-13。

```json
{
  "serverTime":1800000000,"total":1,
  "list":[{"tokenId":"42","name":"火焰精灵","image":"42.png","level":60,"star":5,"attr":1,
           "rarityTier":5,"wear":1,"miningStatus":3,"canStake":false,
           "cooldownEndTime":1800080890,"remainingSeconds":80890}]
}
```

miningStatus=3 只用于挖矿冷却页。卡片置灰，cooldownEndTime 为 Unix 秒。用 remainingSeconds 减去收到响应后经过的秒数，显示 22:28:10，小时可超过 23。到零、切回前台时重查 10-13 和 10-4。仅在 10-4 中出现才允许选择。

```js
const detail = await request(10, 12, { data: JSON.stringify({ miningId: selected.miningId }) });
const cooling = await request(10, 13, { pageNum: 1, pageSize: 20 });
```

解押后由合约校验冷却。10-12 的 cooldownSeconds 为当前配置秒数，0 表示关闭新冷却。已有冷却按每只 NFT 的结束时间倒计时，转让后继续生效。10-8 确认后刷新首页、详情和三个标签。资产归属尚未同步时稍后重查，勿重复发交易。

### 10-14 套餐冷却 · queryLegacyCooldown

通过 `mining.legacyCooldown(2, ["42","43"])` 或以下请求查询。同一批传同一种 NFT，1 为英雄，2 为精灵。每次 1～20 个十进制字符串编号，按输入顺序返回。编号超出 uint256、类型无效或空数组返回 400，链上查询失败返回 503，此时禁用质押并重试。

```js
await request(10, 14, {data: JSON.stringify({nftType:2, tokenIds:["42","43"]})});
```

```json
{"chainId":1320,"nftType":2,"serverTime":1800000000,"list":[
  {"tokenId":"42","cooldownEndTime":1800000060,"remainingSeconds":60},
  {"tokenId":"43","cooldownEndTime":0,"remainingSeconds":0}
]}
```

remainingSeconds 为 0 仅表示已无冷却。老矿池钱包使用 MiningService 地址，质押调用 `stakeNft(miningId, tokenIds, nftType)`，按类型分笔，每个 NFT 对应独立 stakingId。用 10-1 刷新仓位，解押调用 `unstakeNftBatch(stakingIds)`，领取调用 `claimRewardBatch(stakingIds)`，每笔最多 20 条。解押可混合类型且整批成功或回滚，领取可能跳过无收益或非本人记录。老矿池交易等待钱包回执后刷新 10-1、10-2、10-14，10-8 核验提交的 miningId 和登录钱包。

### 精灵页批量操作

10-12 返回 maxBatch（合约上限，当前 20）及 maxStakeCount（上限和剩余精灵容量的较小值）。从 10-4 选择互不重复的编号，逐只核对授权及冷却。授权可能需要多次签名。解押从 10-5 选择，最多 maxBatch 只。每笔批量交易任一项失败都会整体回滚。使用 [钱包适配器](./mining/ElvesMining.mjs) 时，每次只执行用户选定的一种操作。

```js
const ids = selected.map(item => action === "STAKE" ? item.tokenId : item.stakingId);
const onHash = txHash => savePending({action, ids, txHash, chainId, owner, poolAddress, miningId: config.miningId});
const result = action === "STAKE"
  ? await mining.stakeBatch(ids, onHash)
  : await mining.unstakeBatch(ids, onHash);
```

一笔交易只传一个 txHash 给 10-8。按 action 和编号逐个核对所有选中项（套餐解押匹配 stakingId，其余质押和解押匹配 tokenId），不能只看第一条事件。公共池 UNSTAKE 可附带 cooldownEndTime（Unix 秒的十进制字符串），未发冷却事件时省略。CLAIM 可能出现多条，按实际事件展示，不能按数组位置关联 NFT。10-9 同一哈希可能有多行，列表不要按哈希去重。

## 4. 钱包按钮接入

下表为公共池 ABI，套餐方法见文首。两种模式共用下方适配器示例。

| 操作 | 调用目标 | 方法 | 触发条件 |
| --- | --- | --- | --- |
| 检查持有人 | nftAddress | ownerOf(tokenId) | 与登录钱包一致 |
| 检查授权 | nftAddress | getApproved(tokenId)、isApprovedForAll(owner, poolAddress) | 任一已授权即可跳过授权交易 |
| 授权单只精灵 | nftAddress | approve(poolAddress, tokenId) | 等授权回执成功后再质押 |
| 放入挖矿 | poolAddress | stake(tokenId, 2) | 背包可用且钱包、网络、集合匹配 |
| 批量质押 | poolAddress | stakeBatch(ids, ids.map(() => 2)) | 数组长度一致，数量不超过 maxStakeCount |
| 批量退出 | poolAddress | unstakeBatch(ids) | 传 NFT 编号，逐只确认仓位归属 |
| 领取 | poolAddress | claimReward(tokenId) | stakes 返回的 owner 和 nftType 匹配 |
| 退出 | poolAddress | unstake(tokenId) | stakes 返回的 owner 和 nftType 匹配 |

以上写操作均不附带主币，钱包另付网络费用。首次放入可能需要两次钱包确认。下面使用钱包模块，授权检查、签名、等待回执和首次 10-8 查询已封装。savePending 和 refreshPage 由客户端提供。

```js
async function operate(action, item) {
  const { tokenId } = item;
  if (action === "STAKE" && !item.canStake) throw new Error(item.reason || "暂不可质押");
  const send = { STAKE: mining.stake, CLAIM: mining.claim, UNSTAKE: mining.unstake }[action];
  const result = await send(action === "STAKE" ? tokenId : item.stakingId, txHash => {
    // 广播后立即持久化，用于断线或重启后恢复。不要保存私钥或登录令牌。
    savePending({ chainId: config.chainId, owner: config.owner, poolAddress: config.poolAddress,
                  action, tokenId, stakingId: item.stakingId, miningId: config.miningId, txHash });
  });
  if (result.status === "SUCCESS") await refreshPage();
  return result;
}
```

1. 点击后禁用该精灵的重复操作。用户拒签时恢复按钮。若授权已成功但质押被取消，下一次重新检查授权。
2. 广播后出现超时或断线，按原账户、网络和矿池恢复记录。只调用 `mining.receipt(txHash)`，不自动重发。建议每 3 秒查询，等待 60 秒后转为手动刷新。超时不等于失败。
3. 重连查回执时自行核对 events。确认目标操作成功后清除待处理记录，刷新 10-4、10-5、10-7、10-11、10-12、10-13。服务端对持仓与待领取金额缓存 5 秒，匹配回执后会主动失效。
4. 退出后以 10-5 不再包含该 tokenId、冷却期间在 10-13 展示，到期再查 10-4。若历史暂未同步，展示「记录同步中」。

## 5. 联调验收

- 首次质押出现授权和质押两次确认。已有授权时只确认质押。
- 质押成功后，背包标记「挖矿中」，10-5 展示同一 tokenId、开始时间和算力。
- 钱包同时持有其他类型的质押时，精灵列表只显示精灵，切换套餐后持仓和待领仅属于所选套餐。
- 节点异常时保留上次收益，拒签、切换账户和重连均不会自动发起新交易。
- 领取后核对 CLAIM 金额及 10-9 流水，退出后核对 UNSTAKE 及背包状态。

[钱包模块](./mining/ElvesMining.mjs) · [模拟测试](./mining/ElvesMining.test.mjs) · [服务端配置说明](./mining/README.md)
