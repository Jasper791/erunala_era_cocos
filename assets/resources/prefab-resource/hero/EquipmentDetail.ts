import { _decorator, Component, Node } from 'cc';
const { ccclass, property } = _decorator;

@ccclass('Equipment')
export class Equipment extends Component {
    @property({ type: Node, tooltip: '装备图标' })
    public equipmentIcon: Node = null;

    @property({ type: Node, tooltip: '装备名称' })
    public equipmentName: Node = null;

    @property({ type: Node, tooltip: '装备类型' })
    public equipmentType: Node = null;

    @property({ type: Node, tooltip: '装备描述' })
    public equipmentDesc: Node = null;

    @property({ type: Node, tooltip: '装备属性' })
    public equipmentAttr: Node = null;

    @property({ type: Node, tooltip: '装备等级' })
    public equipmentLevel: Node = null;

    @property({ type: Node, tooltip: '装备品质' })
    public equipmentQuality: Node = null;

    @property({ type: Node, tooltip: '装备来源' })
    public equipmentSource: Node = null;
    
    start() {

    }

    update(deltaTime: number) {

    }
}

