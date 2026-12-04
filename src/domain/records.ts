import type { Field, Item } from '../core/types'

export const fields: Field[] = [
  {"key": "height", "label": "湿坯内腔高度", "type": "number", "unit": "mm", "min": 0, "max": 1500, "step": 1},
  {"key": "diameter", "label": "湿坯内径", "type": "number", "unit": "mm", "min": 0, "max": 1000, "step": 1},
]

export const seedRecords: Item[] = [
  {"id": "V07-A", "name": "V-07 内底", "group": "内底", "values": {"height": 0, "diameter": 57}, "note": "擦净底面后量内径，底面定义为液体起点。"},
  {"id": "V07-B", "name": "底部上沿", "group": "底壁", "values": {"height": 18, "diameter": 68}, "note": "弧面过渡用相邻直线段拟合。"},
  {"id": "V07-C", "name": "鼓腹最大内径", "group": "腹段", "values": {"height": 46, "diameter": 90}, "note": "截面与测量轴垂直，记录内径。"},
  {"id": "V07-D", "name": "回肩内侧", "group": "腹段", "values": {"height": 76, "diameter": 84}, "note": "此处开始向杯口收束。"},
  {"id": "V07-E", "name": "沿下内壁", "group": "口缘", "values": {"height": 96, "diameter": 72}, "note": "靠近饮用留边的第一段。"},
  {"id": "V07-F", "name": "口沿内侧", "group": "口缘", "values": {"height": 110, "diameter": 66}, "note": "湿坯截面轮廓在此收口。"},
]
