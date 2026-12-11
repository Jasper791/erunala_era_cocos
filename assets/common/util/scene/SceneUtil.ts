import { director } from 'cc';
import { releaseCache } from "../resource/LoadResource"
import { releaseDirCache } from "../resource/LoadDirResource"
import { SceneLoader } from "../../../script/common/sceneNavigator/SceneLoader"
import { SceneNavigatorManager } from "../../../script/common/sceneNavigator/SceneNavigatorManager"

export async function goScene(sceneName: string, content?: string): Promise<void> {
    await SceneNavigatorManager.push(sceneName);
    releaseCache()
    releaseDirCache()
}

export async function goBack(): Promise<void> {
    if (SceneNavigatorManager.canBack) {
        await SceneNavigatorManager.back();
    } else {
        await SceneNavigatorManager.goRoot("Home");
    }
    releaseCache();
    releaseDirCache();
}

export async function goHome(): Promise<void> {
    await SceneNavigatorManager.goRoot("Home");
    releaseCache();
    releaseDirCache();
}