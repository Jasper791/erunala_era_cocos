import { _decorator, Asset, AssetManager, AudioClip, AudioSource, Component, director, EventTouch, find, Node, Prefab, resources, tween, Vec3 } from 'cc';
import { util } from '../../common/util/Util';
import { getConfig } from '../../common/Config';
import { SceneNavigator } from '../common/SceneNavigator';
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
         SceneNavigator.push('Mining')
    }

    // 打开商店场景
    public async OpenMarketMap() {
       SceneNavigator.push('Market')
    }

    // 打开盲盒
    public async OpenBlindBoxMap() {
       SceneNavigator.push('BlindBox')
    }

    // 打开竞技场（弹出 BattleMap 对话框，而不是直接跳场景）
    public OpenBattleMap() {
        const battleMap = this.node.parent?.getChildByName("BattleMap");
        if (!battleMap) {
            const fallback = find("Canvas/BattleMap");
            if (fallback) {
                this._showBattleMap(fallback);
            } else {
                util.message.showUpMessage(find("Canvas"), "竞技场组件未找到");
            }
            return;
        }
        this._showBattleMap(battleMap);
    }

    private _showBattleMap(battleMap: Node) {
        battleMap.setScale(0, 0, 1);
        battleMap.active = true;
        tween(battleMap).to(0.25, { scale: new Vec3(1, 1, 1) }, { easing: 'backOut' }).start();
    }
    
    // 打开融合
    public async OpenMergeMap() {
        SceneNavigator.push("Merge")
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