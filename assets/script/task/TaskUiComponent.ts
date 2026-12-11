import { _decorator, Component, director, find, Node, Prefab } from 'cc';
import { PreLoadingManager } from "../../resources/prefab-resource/pre-loading/PreLoadingManager";
import { util } from '../../common/util/Util';
import ChainBizServiceNet from '../../serviceNet/ChainBizServiceNet';
import { TaskItem } from '../../resources/prefab-resource/taskItem/TaskItem';
const { ccclass, property } = _decorator;

@ccclass('TaskUiComponent')
export class TaskUiComponent extends Component {

    @property({ type: Node, tooltip: 'scrollView' })
       public scrollView: Node = null


       @property({ type: Node, tooltip: '列表容器' })
       public content: Node = null

    private _destroyed = false

    onDestroy() {
        this._destroyed = true
    }

    // 开始渲染
    protected async start() {
        const loading = PreLoadingManager.instance;
        await loading.show('加载中...');
        loading.setProgress(0.7);
        loading.setProgress(1);
        await new Promise(res => setTimeout(res, 400));
        if (this._destroyed) return
        await loading.hide();
        if (this._destroyed) return
        await this.renderList()
    }

    async renderList() {
        if (this._destroyed || !this.node?.isValid) return
        const prefab = await util.resource.loadResource(
            "prefab-resource/taskItem/TaskItem",
            Prefab
        )
        if (this._destroyed || !this.node?.isValid || !this.content?.isValid) return
        this.content?.children.forEach(c => c.destroy())
        this.content?.removeAllChildren()

        const list = await ChainBizServiceNet.queryChainBizAsync()
        if (this._destroyed || !this.node?.isValid || !this.content?.isValid) return
        for (const record of list) {
            if (this._destroyed || !this.node?.isValid || !this.content?.isValid) break
            const node = await util.resource.createNodeByPrefab(prefab)
            if (this._destroyed || !this.node?.isValid || !this.content?.isValid) break
            this.content?.addChild(node)
            node.getComponent(TaskItem)?.init(record)
        }
    }
    
    // 回主界面
    public async goHome() {
        await util.scene.home()
    }

}