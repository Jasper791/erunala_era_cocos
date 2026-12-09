import { ElvesEnum } from "./ElvesEnum";

export const RegisterElves: ((option: { id: string }) => ClassDecorator) = (option) => {
    return (target: any) => {
        ElvesEnum[option.id] = target.getElvesMateData(option.id)
    }
}