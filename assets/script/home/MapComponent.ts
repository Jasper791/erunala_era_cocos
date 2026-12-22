import { _decorator, Asset, AssetManager, AudioClip, AudioSource, Component, director, EventTouch, find, Node, Prefab, resources, tween, Vec3 } from 'cc';
import { util } from '../../common/util/Util';
import { getConfig } from '../../common/Config';
import { CharacterEnum } from '../../common/game/character/CharacterEnum';
import { ElvesEnum } from '../../common/game/elves/ElvesEnum';
import { common } from '../../common/Common';
import { SceneNavigator } from '../common/sceneNavigator/SceneNavigator';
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
            const allLive = [...fightMap.allLiveCharacterQueue]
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

        const heroKeys = Object.keys(CharacterEnum)
        const elvesKeys = Object.keys(ElvesEnum)
        const randOf = (keys: string[]) => keys[Math.floor(Math.random() * keys.length)] as any
        common.rightCharacterQueue = [1, 2, 3].map(clo => ({
            id: randOf(heroKeys), clo, row: 1, lv: bossLv,
            direction: "right" as const, isBoss: clo === 2, star: 5,
            extra: {
                maxHp: 200 * bossLv / (bossLv + 20) * bossLv,
                defence: 15 * bossLv / (bossLv + 20) * bossLv,
                attack: 15 * bossLv / (bossLv + 20) * bossLv,
                curePercent: -0.4,
            } as any,
        }))
        common.rightElvesQueue = [1, 2, 3].map(clo => ({
            id: randOf(elvesKeys), clo, row: 2, lv: bossLv,
            direction: "right" as const, star: 5,
            extra: {
                maxHp: 120 * bossLv / (bossLv + 20) * bossLv,
                defence: 10 * bossLv / (bossLv + 20) * bossLv,
                attack: 12 * bossLv / (bossLv + 20) * bossLv,
            } as any,
        }))
        const shuffle = <T,>(arr: T[]): T[] => {
            const a = arr.slice()
            for (let i = a.length - 1; i > 0; i--) {
                const j = Math.floor(Math.random() * (i + 1))
                ;[a[i], a[j]] = [a[j], a[i]]
            }
            return a
        }
        const isAvailable = (e: any) => !e.extra || e.extra.action == null || e.extra.action === 0
        const heroSource = shuffle(config.userData.characters.filter(isAvailable)).slice(0, 3)
        common.leftCharacterQueue = heroSource
            .map((e, i) => ({ ...e, direction: "left" as const, row: 1, clo: i + 1 }))
        const elvesSource = shuffle(config.userData.elves.filter(isAvailable)).slice(0, 6)
        common.leftElvesQueue = elvesSource
            .map((e, i) => ({ ...e, direction: "left" as const, row: i < 3 ? 2 : 3, clo: (i % 3) + 1 }))
        if (common.leftElvesQueue.length === 0 && common.leftCharacterQueue.length === 0) {
            util.message.showUpMessage(find("Canvas"), "请先出战至少一只精灵或英雄")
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