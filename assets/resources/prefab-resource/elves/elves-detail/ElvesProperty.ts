import { _decorator, Component, Node } from 'cc';
import { SceneNavigator } from '../../../../script/common/sceneNavigator/SceneNavigator';
const { ccclass, property } = _decorator;

@ccclass('ElvesProperty')
export class ElvesProperty extends Component {
    start() {
        const params = SceneNavigator.takeParams<{ id: number }>();
    }
}