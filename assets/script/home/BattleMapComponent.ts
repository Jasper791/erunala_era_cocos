import { _decorator, Component, director, Label, Node, tween, Vec3 } from 'cc';
import { CharacterComponent } from '../../resources/prefab-resource/CharacterComponent';
import { util } from '../../common/util/Util';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { getConfig } from '../../common/Config';
import {CharacterEnum} from "../../common/game/character/CharacterEnum";
import {ElvesEnum} from "../../common/game/elves/ElvesEnum";
import { common } from '../../common/Common';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
const { ccclass, property } = _decorator;

@ccclass('BattleMapComponent')
export class BattleMapComponent extends Component {

    @property(Node)
    timeShowNode: Node

    update(deltaTime: number) {
        const config = getConfig()
        if (!this.node.active) return
        const gapTime = Date.now() - config.userData.challengeTime.goldMap
        if (gapTime >= 12 * 60 * 60 * 1000) {
            this.timeShowNode.getComponent(Label).string = ""
        } else {
            const nextTime = 12 * 60 * 60 * 1000 - gapTime
            const house = Math.floor(nextTime / 1000 / 60 / 60)
            const minutes = Math.floor(nextTime / 1000 / 60) % 60
            const second = Math.floor(nextTime / 1000) % 60
            this.timeShowNode.getComponent(Label).string =
                "距离下一次挑战有 "
                + (house < 10 ? "0" + house : house)  + ":"
                + (minutes < 10 ? "0" + minutes : minutes) + ":"
                + (second < 10 ? "0" + second : second)
        }
    }

    public closeGoldMap() {
        tween(this.node)
            .to(0.2, { scale: new Vec3(0, 0, 1) }, { easing: 'backIn' })
            .call(() => { this.node.active = false; this.node.setScale(1, 1, 1); })
            .start()
    }

    // 开始战斗
    public async startFight() {
        const config = getConfig()
        // 时间是否到了
        // if (Date.now() - config.userData.challengeTime.goldMap < 12 * 60 * 60 * 1000) {
        //     ToastManager.show("还没有到时间哦，等会再来吧")
        //     return
        // }
        // boss 等级
        const bossLv = 10
        // 确定
        if (!(await DialogManager.confirm("每12小时只有一次挑战机会，确定要继续吗"))) return
        // 定义奖励函数
        common.fightReward.getDiamond = (fightMap) => {
            const allLive = Array.from(fightMap.allLiveCharacterQueue)
            // 获取Boss
            let boss: CharacterComponent = null
            for (let i = 0; i < allLive.length; i++) {
                const characterComponent = allLive[i]
                if (characterComponent.direction !== "right") continue
                boss = characterComponent
                break
            }
            const diamond = Math.random() * 5 * bossLv
            if (boss === null) return Math.floor(diamond)
            return Math.ceil(diamond * boss.state.hp / boss.state.maxHp)
        }
        common.fightReward.getExp = common.fightReward.getSoul = common.fightReward.getGold =
            (fightMap) => {
            const maxGold = 1000 * bossLv
            const allLive = Array.from(fightMap.allLiveCharacterQueue)
            // 获取Boss
            let boss: CharacterComponent = null
            for (let i = 0; i < allLive.length; i++) {
                const characterComponent = allLive[i]
                if (characterComponent.direction !== "right") continue
                boss = characterComponent
                break
            }
            // 根据boss剩余血量进行结算
            let resultGold: number
            if (boss === null) resultGold = maxGold * 1.5
            else resultGold = Math.max(maxGold - maxGold * boss.state.hp / boss.state.maxHp , 200)
            // 暂时不记录时间
            config.userData.challengeTime.goldMap = Date.now()
            return resultGold
        }

        // 敌方 3X3 阵型：全部精灵，9只随机精灵，id 从客户端资源枚举随机
        const elvesKeys = Object.keys(ElvesEnum)
        const randOf = (keys: string[]) => keys[Math.floor(Math.random() * keys.length)] as any
        common.rightCharacterQueue = []
        common.rightElvesQueue = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => ({
            id: randOf(elvesKeys) ,
            clo: ((i - 1) % 3) + 1 ,
            row: Math.floor((i - 1) / 3) + 1 ,
            lv: bossLv ,
            direction: "right" as const ,
            isBoss: i === 5 ,
            star: 5 ,
            extra: {
                maxHp: 150 * bossLv / (bossLv + 20) * bossLv ,
                defence: 12 * bossLv / (bossLv + 20)  * bossLv ,
                attack: 13 * bossLv / (bossLv + 20)  * bossLv ,
                curePercent: -0.3
            } as any
        }))
        const seededRandom = (seed: string) => {
            let h = 0
            for (let i = 0; i < seed.length; i++) {
                h = ((h << 5) - h + seed.charCodeAt(i)) | 0
            }
            return () => {
                h = (h * 9301 + 49297) % 233280
                return h / 233280
            }
        }
        const walletSeed = UserTokenManager.address || 'default_wallet'
        const rand = seededRandom(walletSeed)
        const shuffle = <T,>(arr: T[]): T[] => {
            const a = arr.slice()
            for (let i = a.length - 1; i > 0; i--) {
                const j = Math.floor(rand() * (i + 1))
                ;[a[i], a[j]] = [a[j], a[i]]
            }
            return a
        }
        const isAvailable = (e: any) => !!e && !!e.id && !!ElvesEnum[e.id] && (!e.extra || e.extra.action == null || e.extra.action === 0)
        common.leftCharacterQueue = []
        const allElves = config.userData.elves || []
        const cleanElves = []
        for (let i = 0; i < allElves.length; i++) {
            if (isAvailable(allElves[i])) cleanElves.push(allElves[i])
        }
        config.userData.elves = cleanElves
        const userElves = shuffle(cleanElves)
        const leftMaxHp = 120 * bossLv / (bossLv + 20) * bossLv
        const leftDefence = 10 * bossLv / (bossLv + 20) * bossLv
        const leftAttack = 12 * bossLv / (bossLv + 20) * bossLv
        const picked: any[] = []
        for (let i = 0; i < 9; i++) {
            const src = i < userElves.length ? userElves[i] : null
            const baseExtra = src && src.extra ? { ...src.extra } : {}
            if (!baseExtra.maxHp) baseExtra.maxHp = leftMaxHp
            if (!baseExtra.attack) baseExtra.attack = leftAttack
            if (!baseExtra.defence) baseExtra.defence = leftDefence
            let elfId = src && src.id ? src.id : elvesKeys[Math.floor(rand() * elvesKeys.length)]
            if (!elfId || !ElvesEnum[elfId]) {
                console.warn(`[BattleMap] ⚠️ picked[${i}] 精灵 id 无效(id=${elfId}), 兜底为 "1", elvesKeys=${JSON.stringify(elvesKeys)}`)
                elfId = "1"
            }
            picked.push({
                id: elfId,
                lv: bossLv,
                star: src && src.star ? src.star : 1,
                extra: baseExtra,
            })
        }
        common.leftElvesQueue = picked
            .map((e, i) => ({ ...e, direction: "left" as const, row: Math.floor(i / 3) + 1, clo: (i % 3) + 1 }))
        console.log(`[BattleMap] leftElvesQueue ids: ${common.leftElvesQueue.map((q: any) => q.id).join(', ')}`)
        if (common.leftElvesQueue.length === 0 && common.leftCharacterQueue.length === 0) {
            ToastManager.show("请先出战至少一只精灵或英雄")
            return
        }
        console.log(`[BattleMap] 我方英雄=${common.leftCharacterQueue.length} 只, 精灵=${common.leftElvesQueue.length} 只, 敌方英雄=${common.rightCharacterQueue.length} 只, 精灵=${common.rightElvesQueue.length} 只`)
        await util.scene.go("Fight")
        return
    }
}