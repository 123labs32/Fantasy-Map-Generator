export type BuildingType =
  | "homes"
  | "farms"
  | "mines"
  | "roads"
  | "bridges"
  | "ports"
  | "walls"
  | "forts"
  | "temples"
  | "wonders";

export type ResourceKey = "food" | "wood" | "stone" | "ore" | "tools" | "coin";

export interface ResourceStock {
  food: number;
  wood: number;
  stone: number;
  ore: number;
  tools: number;
  coin: number;
}

export interface BuildingDef {
  type: BuildingType;
  label: string;
  cost: Partial<ResourceStock>;
  labourDays: number;
  skilledRequired: boolean;
  requiresRiver?: boolean;
  requiresCoast?: boolean;
  requiresOre?: boolean;
  minTechLevel: number;
  defenseBonus: number;
  growthBonus: number;
}

export const BUILDING_DEFS: Record<BuildingType, BuildingDef> = {
  homes: {
    type: "homes",
    label: "Homes",
    cost: { wood: 15, stone: 5, food: 10 },
    labourDays: 20,
    skilledRequired: false,
    minTechLevel: 0,
    defenseBonus: 0,
    growthBonus: 0.2
  },
  farms: {
    type: "farms",
    label: "Farms",
    cost: { wood: 12, tools: 4, food: 8 },
    labourDays: 25,
    skilledRequired: false,
    minTechLevel: 0,
    defenseBonus: 0,
    growthBonus: 0.15
  },
  mines: {
    type: "mines",
    label: "Mine",
    cost: { wood: 25, tools: 10, food: 15 },
    labourDays: 45,
    skilledRequired: true,
    requiresOre: true,
    minTechLevel: 1,
    defenseBonus: 0.05,
    growthBonus: 0.1
  },
  roads: {
    type: "roads",
    label: "Road",
    cost: { stone: 20, tools: 5, food: 10 },
    labourDays: 30,
    skilledRequired: false,
    minTechLevel: 1,
    defenseBonus: 0,
    growthBonus: 0.1
  },
  bridges: {
    type: "bridges",
    label: "Bridge",
    cost: { stone: 35, wood: 20, tools: 8, food: 12 },
    labourDays: 50,
    skilledRequired: true,
    requiresRiver: true,
    minTechLevel: 2,
    defenseBonus: 0.1,
    growthBonus: 0.12
  },
  ports: {
    type: "ports",
    label: "Port",
    cost: { wood: 40, stone: 20, tools: 10, food: 15 },
    labourDays: 60,
    skilledRequired: true,
    requiresCoast: true,
    minTechLevel: 2,
    defenseBonus: 0.05,
    growthBonus: 0.25
  },
  walls: {
    type: "walls",
    label: "Walls",
    cost: { stone: 60, wood: 15, tools: 10, food: 20 },
    labourDays: 80,
    skilledRequired: true,
    minTechLevel: 2,
    defenseBonus: 0.45,
    growthBonus: 0
  },
  forts: {
    type: "forts",
    label: "Fortress",
    cost: { stone: 80, ore: 15, tools: 15, food: 25 },
    labourDays: 100,
    skilledRequired: true,
    minTechLevel: 3,
    defenseBonus: 0.7,
    growthBonus: 0
  },
  temples: {
    type: "temples",
    label: "Temple",
    cost: { stone: 45, wood: 20, coin: 40, food: 15 },
    labourDays: 70,
    skilledRequired: true,
    minTechLevel: 1,
    defenseBonus: 0.05,
    growthBonus: 0.1
  },
  wonders: {
    type: "wonders",
    label: "Wonder",
    cost: { stone: 200, ore: 60, wood: 80, tools: 40, coin: 200, food: 80 },
    labourDays: 365,
    skilledRequired: true,
    minTechLevel: 4,
    defenseBonus: 0.5,
    growthBonus: 0.5
  }
};
