import { _decorator, Component, Node } from 'cc';
import { SceneNavigator } from '../../common/sceneNavigator/SceneNavigator';
const { ccclass, property } = _decorator;

@ccclass('ElvesPropertyScene')
export class ElvesPropertyScene extends Component {
    start() {
        const params = SceneNavigator.takeParams<{ id: number }>();
         console.log('ElvesPropertyScene received params:', params);
    }

    onBackClick() {
        // 返回上一个场景
        SceneNavigator.back();
    }

    // 属性点击按钮
    onPropertyClick(propertyName: string) {
       SceneNavigator.push('PropertyDetailScene', { propertyName });
        // 在这里处理属性按钮点击事件，例如显示属性详情等
    }

    // 装备点击按钮
    onEquipmentClick(equipmentName: string) {
        SceneNavigator.push('EquipmentDetailScene', { equipmentName });
        // 在这里处理装备按钮点击事件，例如显示装备详情等
    }

    // 融合点击按钮
    onMergeClick(fusionName: string) {
        SceneNavigator.push('MergeDetailScene', { fusionName });
        // 在这里处理融合按钮点击事件，例如显示融合详情等
    }
    

    update(deltaTime: number) {

    }
}

