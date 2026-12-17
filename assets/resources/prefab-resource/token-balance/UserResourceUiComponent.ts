import { _decorator, Component, Label } from 'cc';
import { getConfig } from "../../../common/Config";
import { util } from "../../../common/util/Util";
import TokenBalance from "../../../script/common/TokenBalance";
const { ccclass } = _decorator;

/** 顶部资源栏：ERA / ERG 为链上代币余额，灵魂为游戏内资源 */
@ccclass('UserResourceUiComponent')
export class UserResourceUiComponent extends Component {
    protected onLoad() {
        TokenBalance.onChange(this.updateUI, this)
    }

    protected start() {
        this.updateUI()
        this.refresh()
    }

    protected onDestroy() {
        TokenBalance.offChange(this.updateUI, this)
    }

    /** 重新查询链上余额，查到后界面自动更新；可绑定到按钮点击 */
    public refresh() {
        void TokenBalance.refresh()
    }

    /** 用已有数据刷新显示，不发请求 */
    public updateUI() {
        this.setNumber("GoldUi", TokenBalance.get("ERG")?.text ?? "--")     // 蓝色 G
        this.setNumber("DiamondUi", TokenBalance.get("ERA")?.text ?? "--")  // 紫色 A
        this.setNumber("SoulStoneUi", util.normalData(getConfig().userData.soul))
    }

    private setNumber(uiName: string, text: string) {
        const label = this.node.getChildByName(uiName)?.getChildByName("Number")?.getComponent(Label)
        if (label) label.string = text
    }
}
