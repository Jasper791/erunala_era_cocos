export interface Option {
    id: string
}

// TODO(资源编号临时方案): 枚举键 "1"-"6" 直接对应 resources/hero-resource/1-6
// 目录编号，目前是临时归类、语义不合理；后期优化方向：以服务端扫链(NFT)
// 决定的英雄类型命名目录并同步调整此处枚举键（详见 HeroServiceNet/Config 中的同款 TODO）
export const CharacterEnum: any = {  }

// 直接静态 import 各资源英雄类 → 手动调用静态方法填充枚举
// 不依赖装饰器，彻底避免循环依赖和装饰器执行时序问题
import { Character as Hero1 } from "../../../resources/hero-resource/1/character"
import { Character as Hero2 } from "../../../resources/hero-resource/2/character"
import { Character as Hero3 } from "../../../resources/hero-resource/3/character"
import { Character as Hero4 } from "../../../resources/hero-resource/4/character"
import { Character as Hero5 } from "../../../resources/hero-resource/5/character"
import { Character as Hero6 } from "../../../resources/hero-resource/6/character"

CharacterEnum["1"] = Hero1.getCharacterMateData("1")
CharacterEnum["2"] = Hero2.getCharacterMateData("2")
CharacterEnum["3"] = Hero3.getCharacterMateData("3")
CharacterEnum["4"] = Hero4.getCharacterMateData("4")
CharacterEnum["5"] = Hero5.getCharacterMateData("5")
CharacterEnum["6"] = Hero6.getCharacterMateData("6")

console.log("[CharacterEnum] ✓ 手动注册完成，keys=", Object.keys(CharacterEnum))