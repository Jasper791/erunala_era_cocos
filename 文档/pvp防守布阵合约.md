防守布阵
代理地址（开发环境）：
0x2A46E836DBF31a3e79320592c638D93f79f134cC
ABI 文件：
abis/DefenseService.json

createTable(uint256,uint256)
[payable 需附带 ETH]
作用：建桌：读取 msg.sender 的精灵布阵（要求 ≥1 只），校验每只精灵归本人、未在战斗/市场/挖矿/挑战中；收取报名费 F 作为押金，写入 DefenseStorage 并锁定全部防守精灵（写入 BattleStorage.elvesLocker）；每人仅可同时拥有 1 张在架桌
权限：任何人可调用（非暂停、非重入）
参数：
参数名
类型
说明
_tradeTypeId
uint256
币种类型 ID
_entryFee
uint256
报名费（=押金，必须 > 0）
触发事件：DefenseTableCreated（topic0 与参数见本合约「事件」小节）
调用方式（发交易，需签名）：
const abi = require("./abis/DefenseService.json"); const addr = addresses.DefenseService; const c = new ethers.Contract(addr, abi, signer); const tx = await c.createTable(<_tradeTypeId>, <_entryFee>), { value: ethers.parseEther("<金额>") }; await tx.wait();

challenge(uint256,uint256[],uint256)
[payable 需附带 ETH]
作用：挑战某桌：校验桌在架、非自挑战、币种匹配、已过该挑战者对该桌的冷却；校验出阵精灵（1~本人布阵数，归本人、未被占用、在本人布阵名单内、不重复）；收取同额报名费 F；调用 TeamV2SettleService 跑战斗并发经验；按胜负分流奖金与手续费——挑战者胜则关桌解锁、防守方胜则保留押金并记录冷却
权限：任何人可调用（非暂停、非重入）
参数：
参数名
类型
说明
_tableId
uint256
目标桌号
_elvesIds
uint256[]
出阵精灵 tokenId 数组（1~6）
_tradeTypeId
uint256
币种类型 ID（须与桌子一致）
触发事件：DefenseSettled、DefenseTableClosed（topic0 与参数见本合约「事件」小节）
调用方式（发交易，需签名）：
const abi = require("./abis/DefenseService.json"); const addr = addresses.DefenseService; const c = new ethers.Contract(addr, abi, signer); const tx = await c.challenge(<_tableId>, <_elvesIds>, <_tradeTypeId>), { value: ethers.parseEther("<金额>") }; await tx.wait();

updateEntryFee(uint256,uint256)
[payable 需附带 ETH]
作用：修改已发布桌的报名费（=押金）：仅桌主人可调用，桌须在架。调高时须随交易补足差额 msg.value = 新费 - 旧费；调低时合约把差额退还给桌主且不得附带原生币；相同则直接返回无资金流。挑战者此后按新报名费挑战，手续费率仍沿用建桌时的快照，已有的挑战冷却不受影响
权限：仅该桌桌主人（非暂停、非重入）
参数：
参数名
类型
说明
_tableId
uint256
桌号
_newFee
uint256
新报名费（必须 > 0）
触发事件：DefenseEntryFeeUpdated（topic0 与参数见本合约「事件」小节）
调用方式（发交易，需签名）：
const abi = require("./abis/DefenseService.json"); const addr = addresses.DefenseService; const c = new ethers.Contract(addr, abi, signer); const tx = await c.updateEntryFee(<_tableId>, <_newFee>), { value: ethers.parseEther("<金额>") }; await tx.wait();