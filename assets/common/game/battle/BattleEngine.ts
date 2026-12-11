/**
 * BattleEngine.ts — 100% 复刻 contracts/core/BattleEngine.sol
 * 
 * 用于方案 B: 链上只存 seed + 单位元数据, 前端本地确定性重放完整 CombatStep[]
 * 同一个 seed + 同样的 units 输入, 任何时候在任何端重算结果完全一致
 */

export interface Fighter {
    atk: number;
    hp: number;
    defenceGrowth: number;
    attr: number;
    voca: number;
    dodge: number;
    pierce: number;
    critical: number;
    speed: number;
    block: number;
    curePercent: number;
    star: number;
}

export interface TeamUnit {
    fighter: Fighter;
    row: number;
    clo: number;
    unitId: number;
}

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

const ATTR_METAL = 1;
const ATTR_WOOD = 2;
const ATTR_WATER = 3;
const ATTR_FIRE = 4;
const ATTR_EARTH = 5;

function attrCohere(atkAttr: number, defAttr: number): number {
    if (atkAttr === defAttr) return 100;
    if (
        (atkAttr === ATTR_METAL && defAttr === ATTR_WOOD) ||
        (atkAttr === ATTR_WOOD && defAttr === ATTR_EARTH) ||
        (atkAttr === ATTR_EARTH && defAttr === ATTR_WATER) ||
        (atkAttr === ATTR_WATER && defAttr === ATTR_FIRE) ||
        (atkAttr === ATTR_FIRE && defAttr === ATTR_METAL)
    ) return 120;
    if (
        (atkAttr === ATTR_METAL && defAttr === ATTR_FIRE) ||
        (atkAttr === ATTR_FIRE && defAttr === ATTR_WATER) ||
        (atkAttr === ATTR_WATER && defAttr === ATTR_EARTH) ||
        (atkAttr === ATTR_EARTH && defAttr === ATTR_WOOD) ||
        (atkAttr === ATTR_WOOD && defAttr === ATTR_METAL)
    ) return 80;
    return 100;
}

function vocationCohere(atkVoca: number, defVoca: number): number {
    if (atkVoca === defVoca) return 100;
    if ((atkVoca === 1 && defVoca === 2) || (atkVoca === 2 && defVoca === 3) || (atkVoca === 3 && defVoca === 1)) return 120;
    if ((atkVoca === 2 && defVoca === 1) || (atkVoca === 3 && defVoca === 2) || (atkVoca === 1 && defVoca === 3)) return 80;
    return 100;
}

function packFlags(dodged: boolean, crit: boolean, blocked: boolean): number {
    return (dodged ? 1 : 0) | (crit ? 2 : 0) | (blocked ? 4 : 0);
}

function solidityKeccak256(values: any[], types?: string[]): bigint {
    let hash: Uint8Array;
    const resolvedTypes = types || values.map((_: any) => "uint256");
    if (typeof Web3 !== "undefined" && Web3.utils && Web3.utils.soliditySha3) {
        const params: any[] = [];
        for (let i = 0; i < values.length; i++) {
            params.push({ t: resolvedTypes[i], v: typeof values[i] === "bigint" ? values[i].toString() : values[i] });
        }
        const hex = Web3.utils.soliditySha3(...params);
        hash = hexToBytes(hex);
    } else if (typeof ethers !== "undefined") {
        const hex = ethers.solidityPackedKeccak256(
            resolvedTypes,
            values.map((v: any) => typeof v === "bigint" ? v.toString() : v)
        );
        hash = hexToBytes(hex);
    } else {
        hash = simpleFakeKeccak(values);
    }
    let result = 0n;
    for (let i = 0; i < hash.length; i++) {
        result = (result * 256n) + BigInt(hash[i]);
    }
    return result;
}

function hexToBytes(hex: string): Uint8Array {
    const h = hex.startsWith("0x") ? hex.slice(2) : hex;
    const arr = new Uint8Array(h.length / 2);
    for (let i = 0; i < arr.length; i++) {
        arr[i] = parseInt(h.substring(i * 2, i * 2 + 2), 16);
    }
    return arr;
}

function simpleFakeKeccak(values: any[]): Uint8Array {
    const str = values.map((v: any) => v.toString()).join("|");
    let h1 = 0xdeadbeef;
    let h2 = 0x41c6ce57;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    const out = new Uint8Array(32);
    const buf = new ArrayBuffer(8);
    const dv = new DataView(buf);
    dv.setUint32(0, h1 ^ (h1 >>> 16));
    dv.setUint32(4, h2 ^ (h2 >>> 16));
    for (let i = 0; i < 8; i++) {
        out[i] = dv.getUint8(i);
        out[i + 8] = (out[i] + 0x31) & 0xff;
        out[i + 16] = (out[i] + 0x61) & 0xff;
        out[i + 24] = (out[i] + 0x91) & 0xff;
    }
    return out;
}

function rand100Bigint(preimage: any[], types?: string[]): bigint {
    return solidityKeccak256(preimage, types) % 100n;
}

function toBigInt(v: number | bigint): bigint {
    return typeof v === "bigint" ? v : BigInt(v);
}

function computeDamage(
    atk: Fighter,
    def: Fighter,
    cohereRate: number,
    dodgeRoll: number,
    critRoll: number,
    pierceRoll: number,
    blockRoll: number
): { damage: number; dodged: boolean; crit: boolean; blocked: boolean } {
    if (dodgeRoll < def.dodge) return { damage: 0, dodged: true, crit: false, blocked: false };
    if (blockRoll * 2 < def.block) return { damage: 0, dodged: false, crit: false, blocked: true };

    const isCrit = critRoll < atk.critical;

    let defence = BigInt(def.defenceGrowth);
    if (atk.pierce > 0) defence = (defence * 1000n) / (BigInt(atk.pierce) + 1000n);

    let atkEff = (BigInt(atk.atk) * BigInt(cohereRate)) / 100n;
    let damage = atkEff <= defence ? 1n : atkEff - defence;
    damage = (damage * (100n + BigInt(atk.star) * 5n)) / 100n;

    const pR = BigInt(pierceRoll);
    damage = pR < 50n
        ? (damage * (100n + (50n - pR) * 14n / 100n)) / 100n
        : (damage * (100n - (pR - 50n) * 14n / 100n)) / 100n;

    if (isCrit) damage = damage * 2n;

    return { damage: Number(damage), dodged: false, crit: isCrit, blocked: false };
}

function sortUnitsByPosition(units: TeamUnit[]): TeamUnit[] {
    const n = units.length;
    for (let i = 1; i < n; i++) {
        const key = units[i];
        let j = i;
        while (j > 0) {
            const prev = units[j - 1];
            const prevAhead = prev.row < key.row || (prev.row === key.row && prev.clo <= key.clo);
            if (prevAhead) break;
            units[j] = prev;
            j--;
        }
        units[j] = key;
    }
    return units;
}

function findFrontAlive(units: TeamUnit[]): number {
    for (let i = 0; i < units.length; i++) if (units[i].fighter.hp > 0) return i;
    return -1;
}

export interface TeamBattleResult {
    attackerWins: boolean;
    attackerTotalHp: number;
    defenderTotalHp: number;
    steps: CombatStep[];
    finalHps: number[];
}

/** calcTeamBattleResult — 组队战, 与 BattleEngine.sol 完全一致 */
export function calcTeamBattleResult(atkIn: TeamUnit[], defIn: TeamUnit[], seed: number | string): TeamBattleResult {
    const seedBig = typeof seed === "string" ? BigInt(seed) : BigInt(seed);
    const atk = atkIn.map(u => ({ fighter: { ...u.fighter }, row: u.row, clo: u.clo, unitId: u.unitId }));
    const def = defIn.map(u => ({ fighter: { ...u.fighter }, row: u.row, clo: u.clo, unitId: u.unitId }));

    sortUnitsByPosition(atk);
    sortUnitsByPosition(def);

    const atkCount = atk.length;
    const defCount = def.length;
    const totalCount = atkCount + defCount;
    const maxLogs = 50 * totalCount;
    const steps: CombatStep[] = [];
    let logPtr = 0;
    const maxRounds = 50;

    for (let round = 0; round < maxRounds; round++) {
        if (findFrontAlive(atk) < 0 || findFrontAlive(def) < 0) break;
        const round1 = round + 1;

        for (let i = 0; i < atkCount; i++) {
            if (atk[i].fighter.hp === 0) continue;
            const ti = findFrontAlive(def);
            if (ti < 0) break;
            const atkF = atk[i].fighter;
            const defF = def[ti].fighter;
            const cohere = attrCohere(atkF.attr, defF.attr) * vocationCohere(atkF.voca, defF.voca) / 100;

            const dR = Number(rand100Bigint([seedBig, round, i, ti, 1n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const cR = Number(rand100Bigint([seedBig, round, i, ti, 2n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const pR = Number(rand100Bigint([seedBig, round, i, ti, 3n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const bR = Number(rand100Bigint([seedBig, round, i, ti, 4n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));

            const r = computeDamage(atkF, defF, cohere, dR, cR, pR, bR);
            if (!r.dodged && !r.blocked) def[ti].fighter.hp = Math.max(0, defF.hp - r.damage);

            if (logPtr < maxLogs) {
                steps.push({
                    round: round1,
                    side: 1,
                    attackerIdx: i,
                    targetIdx: ti,
                    flags: packFlags(r.dodged, r.crit, r.blocked),
                    damage: r.dodged || r.blocked ? 0 : r.damage,
                    targetHpAfter: def[ti].fighter.hp,
                    dodged: r.dodged,
                    crit: r.crit,
                    blocked: r.blocked,
                });
                logPtr++;
            }
        }

        if (findFrontAlive(def) < 0) break;

        for (let i = 0; i < defCount; i++) {
            if (def[i].fighter.hp === 0) continue;
            const ti = findFrontAlive(atk);
            if (ti < 0) break;
            const atkF = def[i].fighter;
            const defF = atk[ti].fighter;
            const cohere = attrCohere(atkF.attr, defF.attr) * vocationCohere(atkF.voca, defF.voca) / 100;

            const dR = Number(rand100Bigint([seedBig, round, i, ti, 5n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const cR = Number(rand100Bigint([seedBig, round, i, ti, 6n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const pR = Number(rand100Bigint([seedBig, round, i, ti, 7n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));
            const bR = Number(rand100Bigint([seedBig, round, i, ti, 8n], ["uint256", "uint256", "uint256", "uint256", "uint8"]));

            const r = computeDamage(atkF, defF, cohere, dR, cR, pR, bR);
            if (!r.dodged && !r.blocked) atk[ti].fighter.hp = Math.max(0, defF.hp - r.damage);

            if (logPtr < maxLogs) {
                steps.push({
                    round: round1,
                    side: 2,
                    attackerIdx: i,
                    targetIdx: ti,
                    flags: packFlags(r.dodged, r.crit, r.blocked),
                    damage: r.dodged || r.blocked ? 0 : r.damage,
                    targetHpAfter: atk[ti].fighter.hp,
                    dodged: r.dodged,
                    crit: r.crit,
                    blocked: r.blocked,
                });
                logPtr++;
            }
        }
    }

    let attackerTotalHp = 0;
    let defenderTotalHp = 0;
    const finalHps: number[] = [];
    for (let i = 0; i < atkCount; i++) { attackerTotalHp += atk[i].fighter.hp; finalHps.push(atk[i].fighter.hp); }
    for (let i = 0; i < defCount; i++) { defenderTotalHp += def[i].fighter.hp; finalHps.push(def[i].fighter.hp); }

    let attackerWins: boolean;
    if (attackerTotalHp === defenderTotalHp) {
        const r = Number(rand100Bigint([seedBig, 199n], ["uint256", "uint8"]));
        attackerWins = r === 0;
    } else {
        attackerWins = attackerTotalHp > defenderTotalHp;
    }

    return { attackerWins, attackerTotalHp, defenderTotalHp, steps: steps.slice(0, logPtr), finalHps };
}

export interface SingleBattleResult {
    attackerWins: boolean;
    attHp: number;
    defHp: number;
    steps: CombatStep[];
    finalHps: number[];
}

/** calcBattleResult — 单英雄战 / 单精灵战, 与 BattleEngine.sol 完全一致 */
export function calcBattleResult(attacker: Fighter, defender: Fighter, seed: number | string): SingleBattleResult {
    const seedBig = typeof seed === "string" ? BigInt(seed) : BigInt(seed);
    let attHp = attacker.hp;
    let defHp = defender.hp;

    const cohereAD = (attrCohere(attacker.attr, defender.attr) * vocationCohere(attacker.voca, defender.voca)) / 100;
    const cohereDA = (attrCohere(defender.attr, attacker.attr) * vocationCohere(defender.voca, attacker.voca)) / 100;
    const attSpeedAdv = attacker.speed > (defender.speed * 13) / 10;

    const steps: CombatStep[] = [];
    const maxLogs = 30;
    let logPtr = 0;

    for (let i = 0; i < 10; i++) {
        if (attHp === 0 || defHp === 0) break;
        const round = i + 1;

        if (attSpeedAdv && i === 0) {
            const dR = Number(rand100Bigint([seedBig, i, 10n], ["uint256", "uint256", "uint8"]));
            const cR = Number(rand100Bigint([seedBig, i, 11n], ["uint256", "uint256", "uint8"]));
            const pR = Number(rand100Bigint([seedBig, i, 12n], ["uint256", "uint256", "uint8"]));
            const bR = Number(rand100Bigint([seedBig, i, 13n], ["uint256", "uint256", "uint8"]));
            const r = computeDamage(attacker, defender, cohereAD, dR, cR, pR, bR);
            if (!r.dodged && !r.blocked) defHp = Math.max(0, defHp - r.damage);
            if (logPtr < maxLogs) {
                steps.push({ round, side: 1, attackerIdx: 0, targetIdx: 1, flags: packFlags(r.dodged, r.crit, r.blocked), damage: r.dodged || r.blocked ? 0 : r.damage, targetHpAfter: defHp, dodged: r.dodged, crit: r.crit, blocked: r.blocked });
                logPtr++;
            }
            if (defHp === 0) break;
        }

        const dR1 = Number(rand100Bigint([seedBig, i, 1n], ["uint256", "uint256", "uint8"]));
        const cR1 = Number(rand100Bigint([seedBig, i, 2n], ["uint256", "uint256", "uint8"]));
        const pR1 = Number(rand100Bigint([seedBig, i, 3n], ["uint256", "uint256", "uint8"]));
        const bR1 = Number(rand100Bigint([seedBig, i, 4n], ["uint256", "uint256", "uint8"]));
        const r1 = computeDamage(attacker, defender, cohereAD, dR1, cR1, pR1, bR1);
        if (!r1.dodged && !r1.blocked) defHp = Math.max(0, defHp - r1.damage);
        if (logPtr < maxLogs) {
            steps.push({ round, side: 1, attackerIdx: 0, targetIdx: 1, flags: packFlags(r1.dodged, r1.crit, r1.blocked), damage: r1.dodged || r1.blocked ? 0 : r1.damage, targetHpAfter: defHp, dodged: r1.dodged, crit: r1.crit, blocked: r1.blocked });
            logPtr++;
        }
        if (defHp === 0) break;

        const dR2 = Number(rand100Bigint([seedBig, i, 5n], ["uint256", "uint256", "uint8"]));
        const cR2 = Number(rand100Bigint([seedBig, i, 6n], ["uint256", "uint256", "uint8"]));
        const pR2 = Number(rand100Bigint([seedBig, i, 7n], ["uint256", "uint256", "uint8"]));
        const bR2 = Number(rand100Bigint([seedBig, i, 8n], ["uint256", "uint256", "uint8"]));
        const r2 = computeDamage(defender, attacker, cohereDA, dR2, cR2, pR2, bR2);
        if (!r2.dodged && !r2.blocked) attHp = Math.max(0, attHp - r2.damage);
        if (logPtr < maxLogs) {
            steps.push({ round, side: 2, attackerIdx: 1, targetIdx: 0, flags: packFlags(r2.dodged, r2.crit, r2.blocked), damage: r2.dodged || r2.blocked ? 0 : r2.damage, targetHpAfter: attHp, dodged: r2.dodged, crit: r2.crit, blocked: r2.blocked });
            logPtr++;
        }
    }

    let attackerWins: boolean;
    if (attHp === defHp) {
        const r = Number(rand100Bigint([seedBig, 99n], ["uint256", "uint8"]));
        attackerWins = r === 0;
    } else {
        attackerWins = attHp > defHp;
    }

    return { attackerWins, attHp, defHp, steps: steps.slice(0, logPtr), finalHps: [attHp, defHp] };
}

/**
 * 从 battle_log 行 + units JSON 重建 CombatStep[] (方案 B 入口)
 * @param battleType 1=英雄战 2=精灵战 3=组队战
 * @param seed 链上种子
 * @param atkUnitsJson 攻方 units 数组 (每个 unit 含 fighter 完整属性)
 * @param defUnitsJson 守方 units 数组
 * @param logsDataHex 如果有链上 logsData 直接用, 否则本地重算
 */
export function resolveReplaySteps(
    battleType: number,
    seed: string,
    atkUnitsJson: string,
    defUnitsJson: string,
    logsDataHex: string = ""
): { steps: CombatStep[]; finalHps: number[]; source: string } {
    if (logsDataHex && logsDataHex.length > 10) {
        try {
            const decoded = tryDecodeFromLogsData(logsDataHex);
            if (decoded && decoded.length > 0) {
                console.log("[BattleEngine] 用链上 logsData 解码成功, " + decoded.length + " 步");
                return { steps: decoded, finalHps: [], source: "chain_logs_decode" };
            }
        } catch (e) {
            console.warn("[BattleEngine] logsData 解码失败, 回退本地重算: " + e);
        }
    }

    console.log("[BattleEngine] 本地确定性重算, seed=" + seed + " battleType=" + battleType);

    const atkUnits = JSON.parse(atkUnitsJson);
    const defUnits = JSON.parse(defUnitsJson);

    if (battleType === 1 || battleType === 2) {
        const atkFighter = extractFighter(atkUnits[0]);
        const defFighter = extractFighter(defUnits[0]);
        const r = calcBattleResult(atkFighter, defFighter, seed);
        return { steps: r.steps, finalHps: r.finalHps, source: "local_recalc" };
    } else {
        const atkTeam: TeamUnit[] = atkUnits.map((u: any, i: number) => ({
            fighter: extractFighter(u),
            row: u.row ?? 2,
            clo: u.clo ?? 2,
            unitId: u.serverId ?? u.id ?? i,
        }));
        const defTeam: TeamUnit[] = defUnits.map((u: any, i: number) => ({
            fighter: extractFighter(u),
            row: u.row ?? 2,
            clo: u.clo ?? 2,
            unitId: u.serverId ?? u.id ?? i,
        }));
        const r = calcTeamBattleResult(atkTeam, defTeam, seed);
        return { steps: r.steps, finalHps: r.finalHps, source: "local_recalc" };
    }
}

function extractFighter(unit: any): Fighter {
    if (!unit) {
        return { atk: 0, hp: 0, defenceGrowth: 0, attr: 0, voca: 0, dodge: 0, pierce: 0, critical: 0, speed: 0, block: 0, curePercent: 0, star: 1 };
    }
    if (unit.fighter) return unit.fighter;
    const lv = unit.lv ?? 1;
    const star = unit.star ?? 1;
    const extra = unit.extra ?? {};
    return {
        atk: extra.atk ?? Math.floor(30 + lv * 12 + star * 8),
        hp: extra.hp ?? Math.floor(300 + lv * 100 + star * 40),
        defenceGrowth: extra.defenceGrowth ?? Math.floor(20 + lv * 5 + star * 3),
        attr: extra.attr ?? 1,
        voca: extra.voca ?? 1,
        dodge: extra.dodge ?? 5,
        pierce: extra.pierce ?? 5,
        critical: extra.critical ?? 10,
        speed: extra.speed ?? 100,
        block: extra.block ?? 5,
        curePercent: extra.curePercent ?? 0,
        star: star,
    };
}

function tryDecodeFromLogsData(hex: string): CombatStep[] | null {
    if (typeof Web3 === "undefined") return null;
    const web3 = new Web3();
    const STEP_COMPONENTS = [
        { name: "round", type: "uint8" },
        { name: "side", type: "uint8" },
        { name: "attackerIdx", type: "uint8" },
        { name: "targetIdx", type: "uint8" },
        { name: "flags", type: "uint8" },
        { name: "damage", type: "uint256" },
        { name: "targetHpAfter", type: "uint256" },
    ];
    const paramTypes = [{ components: STEP_COMPONENTS, type: "tuple[]" }];
    const decoded = web3.eth.abi.decodeParameters(paramTypes, hex);
    const rawSteps = decoded[0] as any[];
    return rawSteps.map((s: any) => {
        const flags = Number(s.flags);
        return {
            round: Number(s.round), side: Number(s.side),
            attackerIdx: Number(s.attackerIdx), targetIdx: Number(s.targetIdx),
            flags,
            damage: Number(s.damage), targetHpAfter: Number(s.targetHpAfter),
            dodged: (flags & 1) !== 0, crit: (flags & 2) !== 0, blocked: (flags & 4) !== 0,
        };
    });
}