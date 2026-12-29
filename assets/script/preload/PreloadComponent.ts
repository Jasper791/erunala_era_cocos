import { _decorator, Component, Prefab, view, ResolutionPolicy } from 'cc';
import { PreLoadingManager } from '../../resources/prefab-resource/pre-loading/PreLoadingManager';
import { util } from '../../common/util/Util';
const { ccclass } = _decorator;

@ccclass('PreloadComponent')
export class PreloadComponent extends Component {

    onLoad() {
        view.setDesignResolutionSize(720, 1280, ResolutionPolicy.FIXED_WIDTH);
    }

    async start() {
        const loading = PreLoadingManager.instance;
        await loading.show('资源加载中...');

        const prefabNames = ["Character", "CharacterAvatar", "popup-summary/confirm-dialog/ConfirmDialog", "LoadData", "ShowData"];
        let done = 0;
        const preloadResults = await Promise.all(prefabNames.map(name =>
            util.resource.loadResource(
                `prefab-resource/${name}`,
                Prefab,
                (err) => console.error(`[Preload] prefab load failed: prefab-resource/${name}`, err)
            ).then((resource) => {
                done++;
                loading.setProgress(0.2 + done * 0.1);
                return { name, resource };
            })
        ));

        const failedPrefabs = preloadResults.filter(result => !result.resource);
        if (failedPrefabs.length > 0) {
            console.error(
                "[Preload] stop before Home because prefab preload failed:",
                failedPrefabs.map(result => result.name).join(", ")
            );
            await loading.hide();
            return;
        }

        loading.setProgress(0.7);
        loading.setMessage('进入场景...');
        await util.scene.go("Home");
    }
}