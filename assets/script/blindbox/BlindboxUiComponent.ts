import { _decorator } from 'cc';
import { BaseSceneUiComponent } from '../common/BaseSceneUiComponent';
import { DialogManager } from '../../resources/prefab-resource/popup-summary/confirm-dialog/DialogManager';
const { ccclass } = _decorator;

@ccclass('BlindboxUiComponent')
export class BlindboxUiComponent extends BaseSceneUiComponent {
    // 开始渲染（空实现：不显示进度条，与基类不同故保留覆盖）
    protected async start() {
    }

    public async showPopWin(){
        if (!(await DialogManager.confirm("确定打开此盲盒吗？"))) return
    }

}
