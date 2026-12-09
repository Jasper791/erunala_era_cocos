export interface Option {
    id: string
}

// TODO(资源编号临时方案): 枚举键 "1"-"3" 直接对应 resources/elves-resource/1-3
// 目录编号，目前是临时归类、语义不合理；后期优化方向：以服务端扫链(NFT)决定的精灵类型
// 命名目录并同步调整此处枚举键（详见 ElvesServiceNet/Config 中的同款 TODO）
export const ElvesEnum: any = {  }

// 直接静态 import 各资源精灵类 → 手动调用静态方法填充枚举
// 不依赖装饰器，彻底避免循环依赖和装饰器执行时序问题
import { Elves001 } from "../../../resources/elves-resource/1/Elves001"
import { Elves002 } from "../../../resources/elves-resource/2/Elves002"
import { Elves003 } from "../../../resources/elves-resource/3/Elves003"

ElvesEnum["1"] = Elves001.getElvesMateData("1")
ElvesEnum["2"] = Elves002.getElvesMateData("2")
ElvesEnum["3"] = Elves003.getElvesMateData("3")

console.log("[ElvesEnum] ✓ 手动注册完成，keys=", Object.keys(ElvesEnum))