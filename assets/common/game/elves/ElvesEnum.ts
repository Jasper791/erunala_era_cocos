export interface Option {
    id: string
}

// TODO(资源编号临时方案): 枚举键 "1"-"13" 直接对应 resources/elves-resource/1-13
// 目录编号，目前是临时归类、语义不合理；后期优化方向：以服务端扫链(NFT)决定的精灵类型
// 命名目录并同步调整此处枚举键（详见 ElvesServiceNet/Config 中的同款 TODO）
export const ElvesEnum: any = {  }

// 直接静态 import 各资源精灵类 → 手动调用静态方法填充枚举
// 不依赖装饰器，彻底避免循环依赖和装饰器执行时序问题
import { Elves001 } from "../../../resources/elves-resource/1/Elves001"
import { Elves002 } from "../../../resources/elves-resource/2/Elves002"
import { Elves003 } from "../../../resources/elves-resource/3/Elves003"
import { Elves004 } from "../../../resources/elves-resource/4/Elves004"
import { Elves005 } from "../../../resources/elves-resource/5/Elves005"
import { Elves006 } from "../../../resources/elves-resource/6/Elves006"
import { Elves007 } from "../../../resources/elves-resource/7/Elves007"
import { Elves008 } from "../../../resources/elves-resource/8/Elves008"
import { Elves009 } from "../../../resources/elves-resource/9/Elves009"
import { Elves010 } from "../../../resources/elves-resource/10/Elves010"
import { Elves011 } from "../../../resources/elves-resource/11/Elves011"
import { Elves012 } from "../../../resources/elves-resource/12/Elves012"
import { Elves013 } from "../../../resources/elves-resource/13/Elves013"

ElvesEnum["1"] = Elves001.getElvesMateData("1")
ElvesEnum["2"] = Elves002.getElvesMateData("2")
ElvesEnum["3"] = Elves003.getElvesMateData("3")
ElvesEnum["4"] = Elves004.getElvesMateData("4")
ElvesEnum["5"] = Elves005.getElvesMateData("5")
ElvesEnum["6"] = Elves006.getElvesMateData("6")
ElvesEnum["7"] = Elves007.getElvesMateData("7")
ElvesEnum["8"] = Elves008.getElvesMateData("8")
ElvesEnum["9"] = Elves009.getElvesMateData("9")
ElvesEnum["10"] = Elves010.getElvesMateData("10")
ElvesEnum["11"] = Elves011.getElvesMateData("11")
ElvesEnum["12"] = Elves012.getElvesMateData("12")
ElvesEnum["13"] = Elves013.getElvesMateData("13")

console.log("[ElvesEnum] ✓ 手动注册完成，keys=", Object.keys(ElvesEnum))