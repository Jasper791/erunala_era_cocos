const COL_X = 430
const ROW_GAP = 370
const ROW0_Y = 300

export const BottomPosition: {x: number , y: number}[][] = [
    [{x: -COL_X, y: -ROW0_Y}        , {x: 0, y: -ROW0_Y}         , {x: COL_X, y: -ROW0_Y}]         ,
    [{x: -COL_X, y: -(ROW0_Y + ROW_GAP)}     , {x: 0, y: -(ROW0_Y + ROW_GAP)}      , {x: COL_X, y: -(ROW0_Y + ROW_GAP)}]     ,
]

export const TopPosition: {x: number , y: number}[][] = [
    [{x: -COL_X, y: ROW0_Y}         , {x: 0, y: ROW0_Y}          , {x: COL_X, y: ROW0_Y}]         ,
    [{x: -COL_X, y: (ROW0_Y + ROW_GAP)}      , {x: 0, y: (ROW0_Y + ROW_GAP)}       , {x: COL_X, y: (ROW0_Y + ROW_GAP)}]      ,
]

const ATTACK_OFFSET = 90

export const BottomAttackPosition: {x: number , y: number}[][] = []
export const TopAttackPosition: {x: number , y: number}[][] = []

for (let i = 0; i < BottomPosition.length; i++) {
    BottomAttackPosition.push([])
    TopAttackPosition.push([])
    for (let j = 0; j < BottomPosition[i].length; j++) {
        BottomAttackPosition[i][j] = {
            x: TopPosition[i][j].x,
            y: TopPosition[i][j].y - ATTACK_OFFSET
        }
        TopAttackPosition[i][j] = {
            x: BottomPosition[i][j].x,
            y: BottomPosition[i][j].y + ATTACK_OFFSET
        }
    }
}

export const LeftPosition = BottomPosition
export const LeftAttackPosition = BottomAttackPosition