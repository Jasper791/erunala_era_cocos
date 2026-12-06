import { _decorator, Component, ScrollView, Vec2 } from 'cc';
import { SceneNavigator } from '../sceneNavigator/SceneNavigator';
import { Http } from './Http';
const { ccclass, property } = _decorator;

interface ListState {
    scrollY: number;
    page: number;
}

@ccclass('ListPage')
export class ListPage extends Component {
    @property(ScrollView) scrollView: ScrollView = null!;

    private page = 1;

    async start() {
        // 如果是从详情页返回，会拿到之前保存的状态
        const state = SceneNavigator.takeParams<ListState>();
        if (state) {
            this.page = state.page;
            await this.loadList(this.page);
            if (!this.isValid) return;
            this.scrollView.scrollToOffset(new Vec2(0, state.scrollY), 0);
        } else {
            await this.loadList(1);
        }
    }

    private async loadList(page: number) {
        try {
            const list = await Http.get<any[]>(`https://your-api.com/list?page=${page}`);
            if (!this.isValid) return;
            this.renderList(list);
        } catch (e) {
            console.error('列表请求失败', e);
        }
    }

    private renderList(list: any[]) {
        // TODO: 实例化列表项，并给每项绑定点击 -> this.onClickItem(item.id)
    }

    /** 点击列表项 */
    onClickItem(id: number) {
        SceneNavigator.push(
            'Detail',
            { id },                                              // 给详情页的参数
            { scrollY: this.scrollView.getScrollOffset().y, page: this.page } // 返回时还原的状态
        );
    }
}
