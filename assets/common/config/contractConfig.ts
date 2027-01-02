/**
 * 代币合约地址，换网络或换合约时只改这里。
 * ABI 不在这里 import：用到的方法在代码里用 abiMethod 声明即可。
 */
export const TOKEN_ADDRESS = {
    ERA: "0xb1Eba5A78C16c0Fc40250AE84dDb88c8804Ce26F",
    ERG: "0x850C1AA8fbe2a89a647843a2E83fA798aF139427",
};

export type TokenSymbol = keyof typeof TOKEN_ADDRESS;

/**
 * 资产页合约（代理地址）。
 * TODO【缺数据】目前只有开发环境地址（2026/12/18 Constantin 提供），pre / prod 地址还没给，
 *   上线前需要按 envMode 区分，或改成从服务端下发（参考 MiningServiceNet.queryMiningContractInfo）。
 */
export const WALLET_CONTRACT = {
    /** 单币质押池：ERA 质押产 ERA，ERG 质押产 ERG */
    StakingPool: {
        ERA: "0x37b45d9b5Ee2DB54b11CAFfe8aF675Ce9BB8095C",
        ERG: "0x29C0EBAb00aD41A7be12Fa5D381cd37311FC26AE",
    } as Record<TokenSymbol, string>,
    /** ERA ⇄ ERG 恒定乘积兑换池 */
    SwapPool: "0xB172Acf44069e003682d4D385b9D4bA64872E32c",
};

/**
 * 布阵合约 FormationStorage 的开发环境地址（代理地址），完整 ABI 见 abis/FormationStorageAbi.json。
 * 正常使用接口 11-14 返回的地址，只有开发环境没取到时才用它，见 FormationContract.address。
 */
export const FORMATION_CONTRACT = "0xA431142cbEDE67b393a6543f0Eb7BD8b6417e700";

/**
 * 精灵合约（代理地址）。
 * TODO【缺数据】目前只有开发环境地址，pre / prod 上线前需要按 envMode 区分。
 */
export const ELVES_CONTRACT = {
    /** ElvesService：合成、升级（《精灵合成和升级合约》文档） */
    Service: "0xb492a4940B6C75DF617D30C81656BA9bD512Dd6a",
    /** 精灵 NFT，合成前要把被销毁的那只授权给 Service。文档没写，从 Service 的链上配置读到 */
    Nft: "0xb11223ea8664ff4fbbc7f5c08248f30722fc7c92",
};

/**
 * 装备合约（代理地址）。
 * TODO【缺数据】目前只有开发环境地址，pre / prod 上线前需要按 envMode 区分。
 */
export const ARMS_CONTRACT = {
    /** ArmsService：穿戴、卸下、升级、融合（《道具合约》文档） */
    Service: "0x20F96555482Ff8126B2f7918DBF4af2a68Bf953a",
    /** 装备 NFT，穿戴和融合前要全部授权给 Service。文档没写，从 Service 的链上配置读到 */
    Nft: "0xbd9bedc3e78fef103b53065879fb9ecf8fe353f4",
};

/**
 * 经验合约（代理地址）。
 * TODO【缺数据】目前只有开发环境地址，pre / prod 上线前需要按 envMode 区分。
 */
export const EXP_CONTRACT = {
    /** ExpService：使用经验包 */
    Service: "0xc8329991c701D7B0B52195d133B8f2c2aCc6D7FC",
    /** 道具合约 Prop_1155，使用经验包前要授权给 Service。文档没写，从 Service 的链上配置读到 */
    Prop: "0x28f6db558b66422c19c9595ab55c35c7b3a344f2",
};
