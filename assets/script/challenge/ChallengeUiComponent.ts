import { _decorator, Component, director, find, Node, Prefab } from "cc";
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from "../../common/util/Util";
import { ChallengeComponent } from "./ChallengeComponent";
const { ccclass, property } = _decorator;

@ccclass("ChallengeUiComponent")
export class ChallengeUiComponent extends Component {

  @property(Node)
  public challengeComponentNode: Node

  // 开始渲染
  protected async start() {
    const loading = PreLoadingManager.instance;
    await loading.show('加载中...');
    loading.setProgress(0.7);
    loading.setProgress(1);
    await new Promise(res => setTimeout(res, 400));
    await loading.hide();
  }

  //打开英雄挑战榜
  public async openChallengeListByHero() {
    const challengeComponent = this.challengeComponentNode.getComponent(ChallengeComponent)
    challengeComponent.renderChallengeList()
    this.closeBattleBase()
  }

  //打开精灵挑战榜
  public async opentChallengeListByElves() {
    const challengeComponent = this.challengeComponentNode.getComponent(ChallengeComponent)
    challengeComponent.renderChallengeList()
    this.closeBattleBase()
  }

  //打开团队挑战榜
  public async openChallengeListByTeam() {
    const challengeComponent = this.challengeComponentNode.getComponent(ChallengeComponent)
    challengeComponent.renderChallengeList()
    this.closeBattleBase()
  }

  // 打开调整类型面板
  public async openBattleBase() {
    this.node.parent.getChildByName("BattleBase").active = true
  }

  // 打开调整类型面板
  public async closeBattleBase() {
    this.node.parent.getChildByName("BattleBase").active = false
  }

  // 回主界面
  public async goHome() {
    await util.scene.home();
  }
}