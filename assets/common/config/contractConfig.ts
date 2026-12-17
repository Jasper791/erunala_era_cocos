/**
 * 代币合约地址，换网络或换合约时只改这里。
 * ABI 不在这里 import：用到的方法在代码里用 abiMethod 声明即可。
 */
export const TOKEN_ADDRESS = {
    ERA: "0xb1Eba5A78C16c0Fc40250AE84dDb88c8804Ce26F",
    ERG: "0x850C1AA8fbe2a89a647843a2E83fA798aF139427",
};

export type TokenSymbol = keyof typeof TOKEN_ADDRESS;
