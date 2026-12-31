import { _decorator, Asset, AssetManager, AudioClip, AudioSource, Component, director, EventTouch, find, Node, Prefab, resources, tween, Vec3 } from 'cc';
import { util } from '../../common/util/Util';
import { ToastManager } from '../../resources/prefab-resource/toast/ToastManager';
import { getConfig } from '../../common/Config';
import { CharacterEnum } from '../../common/game/character/CharacterEnum';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { common } from '../../common/Common';
import { SceneNavigator } from '../common/sceneNavigator/SceneNavigator';
import UserTokenManager from '../../serviceNet/mgr/UserTokenManager';
const { ccclass, property } = _decorator;

@ccclass('MapComponent')
export class MapComponent extends Component {

    protected async start() {
        const config = getConfig()
        // 初始化音乐
        this.initMusic().then()
        // 触摸事件开始
        this.node.on(Node.EventType.TOUCH_MOVE , this.onNodeTouchMove , this)
        this.node.on(Node.EventType.TOUCH_END , this.onNodeTouchEnd , this)
    }

    protected onDestroy(): void {
        // 触摸事件销毁
        this.node.off(Node.EventType.TOUCH_MOVE , this.onNodeTouchMove , this)
        this.node.off(Node.EventType.TOUCH_END , this.onNodeTouchEnd , this)
    }

    // 触摸移动场景
    private $lastPositionX = -1
    private onNodeTouchMove(event: EventTouch) {
        const currentPositionX = event.touch.getLocationX()
        if (this.$lastPositionX !== -1) {
            if (Math.abs(this.node.position.x + (currentPositionX - this.$lastPositionX) * 0.8) < 493)
                this.node.setPosition(
                    this.node.position.x + (currentPositionX - this.$lastPositionX) * 0.8 ,
                    this.node.position.y ,
                    this.node.position.z
                )
        }
        this.$lastPositionX = currentPositionX
        return
    }
    private onNodeTouchEnd() {
        this.$lastPositionX = -1
    }

    // 初始化播放音乐
    private async initMusic() {
        const config = getConfig()
        // 音乐们
        const musics = await util.resource.loadDirResource<AudioClip>("music-resource/home" , AudioClip)
        const music = musics[Math.floor(musics.length * Math.random())]
        const audioSource = this.node.getComponent(AudioSource)
        audioSource.clip = music
        audioSource.volume = config.volume * config.volumeDetail.home
        audioSource.play()
    }

    //Backpack Blindbox Challenge Chat Elves  Level   Wallet

    // 打开晶矿场
    public async OpenMiningMap() {
         SceneNavigator.push('mine')
    }

    // 打开商店场景
    public async OpenMarketMap() {
       await util.scene.go('Market')
    }

    // 打开盲盒
    public async OpenBlindBoxMap() {
       await util.scene.go('BlindBox')
    }

    // 打开竞技场 → 直接进入 Fight.scene
    public async OpenBattleMap() {
        const config = getConfig()
        const bossLv = 10

        common.fightReward.getDiamond = (fightMap) => {
            const allLive = Array.from(fightMap.allLiveCharacterQueue)
            let boss = allLive.find((c: any) => c.direction !== "right")
            const diamond = Math.random() * 5 * bossLv
            if (!boss) return Math.floor(diamond)
            return Math.ceil(diamond * boss.state.hp / boss.state.maxHp)
        }
        common.fightReward.getExp = common.fightReward.getSoul = common.fightReward.getGold = () => {
            const maxGold = 1000 * bossLv
            config.userData.challengeTime.goldMap = Date.now()
            return maxGold
        }

        const elvesKeys = Object.keys(ElvesEnum)
        common.rightCharacterQueue = []
        const rightIds = elvesKeys.slice(0, 6)
        common.rightElvesQueue = rightIds.map((id, i) => ({
            id: id,
            clo: (i % 3) + 1,
            row: Math.floor(i / 3) + 1,
            lv: bossLv,
            direction: "right" as const,
            isBoss: i === 4,
            star: 5,
            extra: {
                maxHp: 150 * bossLv / (bossLv + 20) * bossLv,
                defence: 12 * bossLv / (bossLv + 20) * bossLv,
                attack: 13 * bossLv / (bossLv + 20) * bossLv,
                curePercent: -0.3,
            } as any,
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
        // 优先使用用户布阵出战的精灵队列(elvesQueue), 为空时回退到钱包全部精灵(elves)
        let formationElves = config.userData.elvesQueue || []
        if (!formationElves || formationElves.length === 0) {
            console.warn('[MapComponent] ⚠️ 用户布阵队列为空, 回退到钱包全部精灵')
            formationElves = config.userData.elves || []
        }
        const cleanElves = []
        for (let i = 0; i < formationElves.length; i++) {
            if (isAvailable(formationElves[i])) cleanElves.push(formationElves[i])
        }
        // 布阵数据按用户布阵顺序直接使用, 不再洗牌
        const userElves = cleanElves
        const leftMaxHp = 120 * bossLv / (bossLv + 20) * bossLv
        const leftDefence = 10 * bossLv / (bossLv + 20) * bossLv
        const leftAttack = 12 * bossLv / (bossLv + 20) * bossLv
        common.leftElvesQueue = userElves
            .filter((e: any) => !!e && !!e.id)
            .slice(0, 6)
            .map((e: any, i: number) => {
                const baseExtra = e.extra ? { ...e.extra } : {}
                if (!baseExtra.maxHp) baseExtra.maxHp = leftMaxHp
                if (!baseExtra.attack) baseExtra.attack = leftAttack
                if (!baseExtra.defence) baseExtra.defence = leftDefence
                return {
                    id: e.id,
                    lv: bossLv,
                    star: e.star ? e.star : 1,
                    extra: baseExtra,
                    direction: "left" as const,
                    row: Math.floor(i / 3) + 1,
                    clo: (i % 3) + 1,
                }
            })
        console.log(`[MapComponent] 布阵加载 leftElvesQueue ids: ${common.leftElvesQueue.map((q: any) => q.id).join(', ')}`)
        if (common.leftElvesQueue.length === 0 && common.leftCharacterQueue.length === 0) {
            ToastManager.show("请先出战至少一只精灵或英雄")
            return
        }
        console.log(`[MapComponent] 我方英雄=${common.leftCharacterQueue.length} 只, 精灵=${common.leftElvesQueue.length} 只, 敌方英雄=${common.rightCharacterQueue.length} 只, 精灵=${common.rightElvesQueue.length} 只`)
        await util.scene.go("Fight")
    }
    
    // 打开融合
    public async OpenMergeMap() {
        await util.scene.go("Merge")
    }

    // 打开繁殖
    public async OpenHatchMap() {
        await util.scene.go("Hatch")
    }

    // 打开强化
    public async OpenStrongMap() {
        await util.scene.go("Strong")
    }

    // 打开技能
    public async OpenSkillMap() {
        await util.scene.go("Skill")
    }

    // 打开出招设置
    public async OpenAttackMap() {
        await util.scene.go("Attack")
    }
}