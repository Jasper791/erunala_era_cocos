import { director } from 'cc';
import { releaseCache } from "../resource/LoadResource"
import { releaseDirCache } from "../resource/LoadDirResource"
import { SceneLoader } from "../../../script/common/sceneNavigator/SceneLoader"
import { SceneNavigator } from "../../../script/common/sceneNavigator/SceneNavigator"

export async function goScene(sceneName: string, content?: string): Promise<void> {
    const cur = director.getScene()?.name;
    if (cur && cur !== sceneName) {
        SceneNavigator['_stack'].push({ name: cur });
    }
    try {
        await SceneLoader.instance.load(sceneName)
    } catch (e) {
        console.warn('[SceneUtil] goScene error:', e)
    }
    releaseCache()
    releaseDirCache()
}

export async function goBack(): Promise<void> {
    if (SceneNavigator.canBack) {
        await SceneNavigator.back();
    } else {
        await SceneLoader.instance.load("Home");
    }
    releaseCache();
    releaseDirCache();
}

export async function goHome(): Promise<void> {
    SceneNavigator.clear();
    try {
        await SceneLoader.instance.load("Home");
    } catch (e) {
        console.warn('[SceneUtil] goHome error:', e)
    }
    releaseCache();
    releaseDirCache();
}