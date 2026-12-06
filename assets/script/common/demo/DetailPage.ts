import { _decorator, Component, Label, Node, input, Input, KeyCode, EventKeyboard } from 'cc';
import { SceneNavigator } from '../sceneNavigator/SceneNavigator';
import { Http } from './Http';
const { ccclass, property } = _decorator;

@ccclass('DetailPage')
export class DetailPage extends Component {
    @property(Label) titleLabel: Label = null!;
    @property(Label) contentLabel: Label = null!;
    @property(Node) loadingNode: Node = null!;
    @property(Node) errorNode: Node = null!;     // 错误提示 + 重试按钮（可选）

    private id = 0;

    onEnable()  { input.on(Input.EventType.KEY_UP, this.onKeyUp, this); }
    onDisable() { input.off(Input.EventType.KEY_UP, this.onKeyUp, this); }

    start() {
        const params = SceneNavigator.takeParams<{ id: number }>();
        if (!params) {
            console.warn('没有收到参数（可能是直接预览该场景）');
            return;
        }
        this.id = params.id;
        this.loadDetail();
    }

    /** 加载详情（也可绑定到“重试”按钮） */
    async loadDetail() {
        this.setLoading(true);
        if (this.errorNode) this.errorNode.active = false;
        try {
            const detail = await Http.get<{ title: string; content: string }>(
                `https://your-api.com/detail?id=${this.id}`
            );
            if (!this.isValid) return;           // 请求期间用户已离开
            this.titleLabel.string = detail.title;
            this.contentLabel.string = detail.content;
        } catch (e) {
            console.error('详情请求失败', e);
            if (this.isValid && this.errorNode) this.errorNode.active = true;
        } finally {
            if (this.isValid) this.setLoading(false);
        }
    }

    /** 返回按钮 */
    onClickBack() {
        SceneNavigator.back();
    }

    private setLoading(show: boolean) {
        if (this.loadingNode) this.loadingNode.active = show;
    }

    /** Android 返回键 / ESC */
    private onKeyUp(e: EventKeyboard) {
        if (e.keyCode === KeyCode.MOBILE_BACK || e.keyCode === KeyCode.ESCAPE) {
            this.onClickBack();
        }
    }
}
