import { CharacterEnum } from "./CharacterEnum";

export const RegisterCharacter: ((option: { id: string }) => ClassDecorator) = (option) => {
    return (target: any) => {
        CharacterEnum[option.id] = target.getCharacterMateData(option.id)
    }
}