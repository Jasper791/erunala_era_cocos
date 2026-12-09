const COL_X = 240
const ROW_GAP = 230
const ROW0_Y = 360

export const BottomPosition: {x: number , y: number}[][] = [
    [{x: -COL_X, y: -ROW0_Y}        , {x: 0, y: -ROW0_Y}        , {x: COL_X, y: -ROW0_Y}]        ,
    [{x: -COL_X, y: -(ROW0_Y + ROW_GAP)}     , {x: 0, y: -(ROW0_Y + ROW_GAP)}     , {x: COL_X, y: -(ROW0_Y + ROW_GAP)}]     ,
    [{x: -COL_X, y: -(ROW0_Y + ROW_GAP*2)}   , {x: 0, y: -(ROW0_Y + ROW_GAP*2)}   , {x: COL_X, y: -(ROW0_Y + ROW_GAP*2)}]   ,
]

export const TopPosition: {x: number , y: number}[][] = [
    [{x: -COL_X, y: ROW0_Y}         , {x: 0, y: ROW0_Y}         , {x: COL_X, y: ROW0_Y}]         ,
    [{x: -COL_X, y: (ROW0_Y + ROW_GAP)}      , {x: 0, y: (ROW0_Y + ROW_GAP)}      , {x: COL_X, y: (ROW0_Y + ROW_GAP)}]      ,
    [{x: -COL_X, y: (ROW0_Y + ROW_GAP*2)}    , {x: 0, y: (ROW0_Y + ROW_GAP*2)}    , {x: COL_X, y: (ROW0_Y + ROW_GAP*2)}]    ,
]

const ATTACK_OFFSET = 160

export const BottomAttackPosition: {x: number , y: number}[][] = []
export const TopAttackPosition: {x: number , y: number}[][] = []

for (let i = 0; i < 3; i++) {
    BottomAttackPosition.push([])
    TopAttackPosition.push([])
    for (let j = 0; j < 3; j++) {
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