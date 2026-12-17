 import ERAABi from "./abis/ERAToken.json";
import ERGABi from "./abis/ERGToken.json";

const ERA_TokenAddress = "0xb1Eba5A78C16c0Fc40250AE84dDb88c8804Ce26F";
const ERG_TokenAddress = "0x850C1AA8fbe2a89a647843a2E83fA798aF139427";

export const contractConfig = {
    [ERA_TokenAddress]: {
        abi: ERAABi,
        address: ERA_TokenAddress
    },
    [ERG_TokenAddress]: {
        abi: ERGABi,
        address: ERG_TokenAddress
    }
};
