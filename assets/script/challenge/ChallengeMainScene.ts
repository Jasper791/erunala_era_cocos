import { _decorator, Button, Component, Node } from 'cc';
import { SceneNavigatorManager } from '../common/sceneNavigator/SceneNavigatorManager';
const { ccclass, property } = _decorator;

@ccclass('ChallengeMainScene')
export class ChallengeMainScene extends Component {
    @property({type:Button, visible:true})
    spriteChallengeEntryBtn: Button = null!;

    onLoad() {
        this.spriteChallengeEntryBtn.node.on(Button.EventType.CLICK, this.onSpriteChallengeEntryBtnClick, this);
    }

    onDestroy() {
        this.spriteChallengeEntryBtn?.node?.off(Button.EventType.CLICK, this.onSpriteChallengeEntryBtnClick, this);
    }

    onSpriteChallengeEntryBtnClick() {
        console.log("Sprite Challenge Entry Btn Clicked");
        SceneNavigatorManager.push("SpriteChallenge", { level: 1 });
    }
}

