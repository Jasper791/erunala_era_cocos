import { _decorator, Component, director, find, Node } from 'cc';
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from '../../common/util/Util';
const { ccclass, property } = _decorator;

@ccclass('LoginserverUiComponent')
export class LoginserverUiComponent extends Component {

    // 开始渲染
    protected async start() {
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.7);
        //await this.rerender()
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 400));
        await loading.hide();
    }

    // 回主界面
    public async goHome() {
        await util.scene.home()
    }

}


