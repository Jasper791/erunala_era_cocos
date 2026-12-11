declare var Web3: any;

export interface CombatStep {
    round: number;
    side: number;
    attackerIdx: number;
    targetIdx: number;
    flags: number;
    damage: number;
    targetHpAfter: number;
    dodged: boolean;
    crit: boolean;
    blocked: boolean;
}

export interface ReplayBattleLog {
    battleType: number;
    seed: string;
    steps: CombatStep[];
    finalHps: number[];
}

const STEP_COMPONENTS = [
    { name: "round", type: "uint8" },
    { name: "side", type: "uint8" },
    { name: "attackerIdx", type: "uint8" },
    { name: "targetIdx", type: "uint8" },
    { name: "flags", type: "uint8" },
    { name: "damage", type: "uint256" },
    { name: "targetHpAfter", type: "uint256" },
];

export function decodeBattleLogs(logsDataHex: string): CombatStep[] {
    if (!logsDataHex || logsDataHex === "0x") return [];
    if (typeof Web3 === "undefined") {
        console.warn("[BattleLogDecoder] Web3 未加载, 无法解码");
        return [];
    }

    const web3 = new Web3();
    const paramTypes = [{ components: STEP_COMPONENTS, type: "tuple[]" }];
    const decoded = web3.eth.abi.decodeParameters(paramTypes, logsDataHex);
    const rawSteps = decoded[0] as any[];

    return rawSteps.map((s: any) => {
        const flags = Number(s.flags);
        return {
            round: Number(s.round),
            side: Number(s.side),
            attackerIdx: Number(s.attackerIdx),
            targetIdx: Number(s.targetIdx),
            flags,
            damage: Number(s.damage),
            targetHpAfter: Number(s.targetHpAfter),
            dodged: (flags & 1) !== 0,
            crit: (flags & 2) !== 0,
            blocked: (flags & 4) !== 0,
        };
    });
}

export function parseFinalHps(finalHpsStr: string): number[] {
    if (!finalHpsStr) return [];
    return finalHpsStr.split(",").map(s => parseInt(s.trim(), 10)).filter(n => !isNaN(n));
}

export function buildReplayLog(battleType: number, seed: string, logsDataHex: string, finalHpsStr: string): ReplayBattleLog {
    return {
        battleType,
        seed,
        steps: decodeBattleLogs(logsDataHex),
        finalHps: parseFinalHps(finalHpsStr),
    };
}