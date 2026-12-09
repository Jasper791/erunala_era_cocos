import { _decorator, Component } from 'cc';
import { PreLoadingManager } from '../../resources/prefab-resource/pre-loading/PreLoadingManager';
import { util } from '../../common/util/Util';

export class BaseSceneUiComponent extends Component {
    protected async start() {
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.7);
        await this.rerender();
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 400));
        await loading.hide();
    }

    protected async rerender() {}

    public async goHome() {
        await util.scene.home();
    }
}