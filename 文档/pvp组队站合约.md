组队战
代理地址（开发环境）：
0x0d67dc0AfE457e3bC76967AA05Cf5DE9f1f9C7AB
ABI 文件：
abis/TeamBattleV2Service.json

joinTeamV2(uint256,uint256[],uint256,uint256)
[payable 需附带 ETH]
作用：组队战 V2 报名：校验分组开放、币种开放且匹配；精灵 1~min(group.teamSize, 本人布阵数)，须归本人、未被占用、在本人布阵名单内、不重复；若带英雄则校验英雄归本人且未被占用并读取英雄站位；收取报名费 group.teamEntryFee；锁定英雄（若有）与全部出战精灵；写入 TeamBattleV2Storage 并填入该组第一/第二方槽位。★ 组满即开战：本次报名使该组凑满两方时，在同一笔交易内直接完成战斗结算与资金分配，前端无需再调用 settleTeamV2
权限：任何人可调用（非暂停、非重入）
参数：
参数名
类型
说明
_heroId
uint256
英雄 tokenId（0 = 纯精灵队）
_elvesIds
uint256[]
出战精灵 tokenId 数组（1~6）
_groupId
uint256
BattleGroup 分组 ID
_tradeTypeId
uint256
币种类型 ID（须与分组一致）
触发事件：TeamV2Joined、TeamV2Settled（topic0 与参数见本合约「事件」小节）
调用方式（发交易，需签名）：
const abi = require("./abis/TeamBattleV2Service.json"); const addr = addresses.TeamBattleV2Service; const c = new ethers.Contract(addr, abi, signer); const tx = await c.joinTeamV2(<_heroId>, <_elvesIds>, <_groupId>, <_tradeTypeId>), { value: ethers.parseEther("<金额>") }; await tx.wait();

claimRefundV2(uint256)
作用：超时退款：仅报名者本人可在分组未组满且超过 settleDelay 后调用，退还报名费 − quitAmount 罚金，并解锁英雄与精灵、删除战斗记录
权限：仅报名者本人（非暂停、非重入）
参数：
参数名
类型
说明
_battleId
uint256
战斗记录 ID
触发事件：TeamV2Refunded（topic0 与参数见本合约「事件」小节）
调用方式（发交易，需签名）：
const abi = require("./abis/TeamBattleV2Service.json"); const addr = addresses.TeamBattleV2Service; const c = new ethers.Contract(addr, abi, signer); const tx = await c.claimRefundV2(<_battleId>); await tx.wait();