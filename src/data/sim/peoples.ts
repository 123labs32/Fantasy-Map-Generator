export type PeopleCategory = "nation" | "kin" | "rare_individual";

export type PeopleDiet = "omnivore" | "herbivore" | "carnivore" | "miner_trade" | "magical";

export type ArchitectureStyle =
  | "stone_keep"
  | "living_wood"
  | "delved"
  | "hill_hole"
  | "grove"
  | "cavern"
  | "camp"
  | "eyrie"
  | "lair"
  | "spire";

export interface PeopleValues {
  honor: number; // 0-1
  wealth: number;
  kin: number;
  lore: number;
  dominion: number;
  craft: number;
  nature: number;
  survival: number;
}

export interface PeopleSkills {
  farming: number; // 0-2 multiplier
  mining: number;
  forestry: number;
  craft: number;
  war: number;
  lore: number;
  seafaring: number;
  stealth: number;
}

/** Pure data definition for a people/species. No alignment locks; names are swappable via NamePack. */
export interface PeopleDef {
  id: number;
  key: string;
  name: string;
  plural: string;
  nameBaseId: string; // matches src/data/name-bases/*.ts
  category: PeopleCategory;
  lifespanYears: number;
  maturityYears: number;
  fertilityRate: number; // annual births per capita (approx)
  baseMortality: number; // annual baseline mortality rate
  foodNeed: number;
  waterNeed: number;
  diet: PeopleDiet;
  elevationRange: [number, number];
  preferredTemp: [number, number]; // Celsius
  preferredMoisture: [number, number]; // 100mm prec units
  skills: PeopleSkills;
  values: PeopleValues;
  architecture: ArchitectureStyle;
  techAffinity: number; // research multiplier
}

export interface NamePack {
  id: string;
  label: string;
  peoples: Record<string, { name: string; plural: string }>;
}

/** Default Middle-earth-inspired peoples roster. Rare beings are individuals, never nations. */
export const DEFAULT_PEOPLES: readonly PeopleDef[] = [
  {
    id: 1,
    key: "men",
    name: "Man",
    plural: "Men",
    nameBaseId: "human-generic",
    category: "nation",
    lifespanYears: 75,
    maturityYears: 18,
    fertilityRate: 0.032,
    baseMortality: 0.022,
    foodNeed: 1.0,
    waterNeed: 1.0,
    diet: "omnivore",
    elevationRange: [20, 62],
    preferredTemp: [4, 26],
    preferredMoisture: [5, 22],
    skills: { farming: 1.2, mining: 0.9, forestry: 1.0, craft: 1.0, war: 1.0, lore: 1.0, seafaring: 1.2, stealth: 0.9 },
    values: { honor: 0.55, wealth: 0.65, kin: 0.6, lore: 0.5, dominion: 0.6, craft: 0.55, nature: 0.4, survival: 0.7 },
    architecture: "stone_keep",
    techAffinity: 1.05
  },
  {
    id: 2,
    key: "elves",
    name: "Elf",
    plural: "Elves",
    nameBaseId: "sindarin",
    category: "nation",
    lifespanYears: 900,
    maturityYears: 50,
    fertilityRate: 0.008,
    baseMortality: 0.005,
    foodNeed: 0.75,
    waterNeed: 0.9,
    diet: "herbivore",
    elevationRange: [20, 58],
    preferredTemp: [6, 22],
    preferredMoisture: [9, 25],
    skills: { farming: 0.9, mining: 0.7, forestry: 1.6, craft: 1.4, war: 1.1, lore: 1.6, seafaring: 1.4, stealth: 1.4 },
    values: {
      honor: 0.75,
      wealth: 0.35,
      kin: 0.7,
      lore: 0.9,
      dominion: 0.25,
      craft: 0.8,
      nature: 0.95,
      survival: 0.55
    },
    architecture: "living_wood",
    techAffinity: 1.25
  },
  {
    id: 3,
    key: "dwarves",
    name: "Dwarf",
    plural: "Dwarves",
    nameBaseId: "dwarven",
    category: "nation",
    lifespanYears: 250,
    maturityYears: 30,
    fertilityRate: 0.015,
    baseMortality: 0.01,
    foodNeed: 1.1,
    waterNeed: 0.9,
    diet: "miner_trade",
    elevationRange: [50, 100],
    preferredTemp: [-6, 16],
    preferredMoisture: [3, 20],
    skills: { farming: 0.6, mining: 1.8, forestry: 0.7, craft: 1.8, war: 1.3, lore: 1.1, seafaring: 0.4, stealth: 0.8 },
    values: { honor: 0.85, wealth: 0.9, kin: 0.85, lore: 0.6, dominion: 0.4, craft: 0.95, nature: 0.3, survival: 0.7 },
    architecture: "delved",
    techAffinity: 1.2
  },
  {
    id: 4,
    key: "hobbits",
    name: "Hobbit",
    plural: "Hobbits",
    nameBaseId: "halfling",
    category: "nation",
    lifespanYears: 100,
    maturityYears: 33,
    fertilityRate: 0.028,
    baseMortality: 0.016,
    foodNeed: 1.25,
    waterNeed: 1.0,
    diet: "omnivore",
    elevationRange: [20, 42],
    preferredTemp: [8, 20],
    preferredMoisture: [8, 18],
    skills: { farming: 1.6, mining: 0.6, forestry: 1.0, craft: 1.0, war: 0.5, lore: 0.8, seafaring: 0.4, stealth: 1.6 },
    values: {
      honor: 0.6,
      wealth: 0.45,
      kin: 0.95,
      lore: 0.45,
      dominion: 0.05,
      craft: 0.65,
      nature: 0.8,
      survival: 0.8
    },
    architecture: "hill_hole",
    techAffinity: 0.75
  },
  {
    id: 5,
    key: "ents",
    name: "Ent",
    plural: "Ents",
    nameBaseId: "quenya",
    category: "kin",
    lifespanYears: 2500,
    maturityYears: 120,
    fertilityRate: 0.002,
    baseMortality: 0.001,
    foodNeed: 0.2,
    waterNeed: 1.4,
    diet: "herbivore",
    elevationRange: [22, 55],
    preferredTemp: [4, 22],
    preferredMoisture: [12, 30],
    skills: { farming: 0.5, mining: 0.2, forestry: 2.0, craft: 0.4, war: 1.6, lore: 1.3, seafaring: 0.1, stealth: 1.2 },
    values: { honor: 0.7, wealth: 0.05, kin: 0.9, lore: 0.75, dominion: 0.1, craft: 0.2, nature: 1.0, survival: 0.6 },
    architecture: "grove",
    techAffinity: 0.3
  },
  {
    id: 6,
    key: "orcs",
    name: "Orc",
    plural: "Orcs",
    nameBaseId: "orc",
    category: "nation",
    lifespanYears: 60,
    maturityYears: 12,
    fertilityRate: 0.045,
    baseMortality: 0.032,
    foodNeed: 0.9,
    waterNeed: 0.8,
    diet: "carnivore",
    elevationRange: [25, 85],
    preferredTemp: [-2, 28],
    preferredMoisture: [2, 16],
    skills: { farming: 0.5, mining: 1.2, forestry: 0.8, craft: 0.9, war: 1.2, lore: 0.5, seafaring: 0.6, stealth: 1.0 },
    values: { honor: 0.2, wealth: 0.6, kin: 0.45, lore: 0.2, dominion: 0.9, craft: 0.5, nature: 0.1, survival: 0.85 },
    architecture: "cavern",
    techAffinity: 0.75
  },
  {
    id: 7,
    key: "uruk_hai",
    name: "Uruk-hai",
    plural: "Uruk-hai",
    nameBaseId: "orc",
    category: "nation",
    lifespanYears: 70,
    maturityYears: 14,
    fertilityRate: 0.025,
    baseMortality: 0.02,
    foodNeed: 1.15,
    waterNeed: 0.9,
    diet: "carnivore",
    elevationRange: [25, 80],
    preferredTemp: [0, 30],
    preferredMoisture: [2, 18],
    skills: { farming: 0.6, mining: 1.1, forestry: 0.7, craft: 1.2, war: 1.5, lore: 0.6, seafaring: 0.5, stealth: 0.7 },
    values: {
      honor: 0.45,
      wealth: 0.45,
      kin: 0.5,
      lore: 0.3,
      dominion: 0.95,
      craft: 0.75,
      nature: 0.15,
      survival: 0.75
    },
    architecture: "stone_keep",
    techAffinity: 0.9
  },
  {
    id: 8,
    key: "goblins",
    name: "Goblin",
    plural: "Goblins",
    nameBaseId: "goblin",
    category: "nation",
    lifespanYears: 50,
    maturityYears: 10,
    fertilityRate: 0.05,
    baseMortality: 0.036,
    foodNeed: 0.7,
    waterNeed: 0.7,
    diet: "omnivore",
    elevationRange: [35, 95],
    preferredTemp: [-4, 22],
    preferredMoisture: [2, 18],
    skills: { farming: 0.4, mining: 1.4, forestry: 0.6, craft: 1.1, war: 0.9, lore: 0.5, seafaring: 0.3, stealth: 1.5 },
    values: {
      honor: 0.15,
      wealth: 0.75,
      kin: 0.4,
      lore: 0.3,
      dominion: 0.65,
      craft: 0.65,
      nature: 0.15,
      survival: 0.95
    },
    architecture: "cavern",
    techAffinity: 0.8
  },
  {
    id: 9,
    key: "trolls",
    name: "Troll",
    plural: "Trolls",
    nameBaseId: "giant",
    category: "kin",
    lifespanYears: 180,
    maturityYears: 25,
    fertilityRate: 0.009,
    baseMortality: 0.007,
    foodNeed: 2.0,
    waterNeed: 1.1,
    diet: "carnivore",
    elevationRange: [35, 90],
    preferredTemp: [-8, 18],
    preferredMoisture: [3, 20],
    skills: { farming: 0.2, mining: 1.1, forestry: 0.5, craft: 0.4, war: 1.7, lore: 0.2, seafaring: 0.1, stealth: 0.3 },
    values: { honor: 0.25, wealth: 0.55, kin: 0.5, lore: 0.1, dominion: 0.7, craft: 0.2, nature: 0.35, survival: 0.9 },
    architecture: "lair",
    techAffinity: 0.2
  },
  {
    id: 10,
    key: "wargs",
    name: "Warg",
    plural: "Wargs",
    nameBaseId: "goblin",
    category: "kin",
    lifespanYears: 25,
    maturityYears: 3,
    fertilityRate: 0.04,
    baseMortality: 0.032,
    foodNeed: 1.1,
    waterNeed: 0.8,
    diet: "carnivore",
    elevationRange: [22, 65],
    preferredTemp: [-10, 20],
    preferredMoisture: [3, 18],
    skills: { farming: 0.0, mining: 0.0, forestry: 0.4, craft: 0.0, war: 1.3, lore: 0.2, seafaring: 0.0, stealth: 1.6 },
    values: { honor: 0.3, wealth: 0.1, kin: 0.85, lore: 0.1, dominion: 0.65, craft: 0.0, nature: 0.7, survival: 0.95 },
    architecture: "camp",
    techAffinity: 0.05
  },
  {
    id: 11,
    key: "great_eagles",
    name: "Great Eagle",
    plural: "Great Eagles",
    nameBaseId: "celestial",
    category: "kin",
    lifespanYears: 400,
    maturityYears: 20,
    fertilityRate: 0.006,
    baseMortality: 0.004,
    foodNeed: 1.0,
    waterNeed: 0.7,
    diet: "carnivore",
    elevationRange: [70, 100],
    preferredTemp: [-12, 16],
    preferredMoisture: [2, 20],
    skills: { farming: 0.0, mining: 0.0, forestry: 0.4, craft: 0.0, war: 1.6, lore: 1.1, seafaring: 0.0, stealth: 1.2 },
    values: { honor: 0.9, wealth: 0.05, kin: 0.8, lore: 0.6, dominion: 0.2, craft: 0.0, nature: 0.95, survival: 0.7 },
    architecture: "eyrie",
    techAffinity: 0.15
  },
  {
    id: 12,
    key: "half_elves",
    name: "Half-elf",
    plural: "Half-elves",
    nameBaseId: "sindarin",
    category: "nation",
    lifespanYears: 250,
    maturityYears: 22,
    fertilityRate: 0.016,
    baseMortality: 0.011,
    foodNeed: 0.9,
    waterNeed: 0.95,
    diet: "omnivore",
    elevationRange: [20, 58],
    preferredTemp: [6, 24],
    preferredMoisture: [7, 24],
    skills: {
      farming: 1.0,
      mining: 0.8,
      forestry: 1.2,
      craft: 1.25,
      war: 1.15,
      lore: 1.4,
      seafaring: 1.35,
      stealth: 1.15
    },
    values: { honor: 0.7, wealth: 0.5, kin: 0.65, lore: 0.8, dominion: 0.4, craft: 0.7, nature: 0.7, survival: 0.65 },
    architecture: "stone_keep",
    techAffinity: 1.2
  },
  {
    id: 13,
    key: "druedain",
    name: "Drúedain",
    plural: "Drúedain",
    nameBaseId: "basque",
    category: "nation",
    lifespanYears: 70,
    maturityYears: 16,
    fertilityRate: 0.025,
    baseMortality: 0.02,
    foodNeed: 0.85,
    waterNeed: 1.0,
    diet: "omnivore",
    elevationRange: [20, 52],
    preferredTemp: [6, 24],
    preferredMoisture: [10, 26],
    skills: { farming: 0.8, mining: 0.5, forestry: 1.6, craft: 1.1, war: 1.0, lore: 0.9, seafaring: 0.4, stealth: 1.8 },
    values: { honor: 0.75, wealth: 0.15, kin: 0.9, lore: 0.65, dominion: 0.1, craft: 0.7, nature: 0.95, survival: 0.9 },
    architecture: "grove",
    techAffinity: 0.55
  },
  {
    id: 14,
    key: "skin_changers",
    name: "Skin-changer",
    plural: "Skin-changers",
    nameBaseId: "nordic",
    category: "kin",
    lifespanYears: 140,
    maturityYears: 20,
    fertilityRate: 0.015,
    baseMortality: 0.012,
    foodNeed: 1.2,
    waterNeed: 1.0,
    diet: "omnivore",
    elevationRange: [22, 60],
    preferredTemp: [0, 18],
    preferredMoisture: [8, 22],
    skills: { farming: 1.1, mining: 0.5, forestry: 1.5, craft: 0.9, war: 1.6, lore: 0.7, seafaring: 0.3, stealth: 1.3 },
    values: { honor: 0.8, wealth: 0.2, kin: 0.85, lore: 0.4, dominion: 0.25, craft: 0.5, nature: 0.95, survival: 0.85 },
    architecture: "grove",
    techAffinity: 0.5
  },
  // Rare beings: always individuals, never nations
  {
    id: 15,
    key: "dragons",
    name: "Dragon",
    plural: "Dragons",
    nameBaseId: "dovahzul",
    category: "rare_individual",
    lifespanYears: 3000,
    maturityYears: 100,
    fertilityRate: 0,
    baseMortality: 0.0002,
    foodNeed: 4.0,
    waterNeed: 0.5,
    diet: "carnivore",
    elevationRange: [55, 100],
    preferredTemp: [-10, 40],
    preferredMoisture: [0, 20],
    skills: { farming: 0, mining: 0, forestry: 0, craft: 0.5, war: 2.0, lore: 1.5, seafaring: 0, stealth: 0.8 },
    values: { honor: 0.3, wealth: 1.0, kin: 0.1, lore: 0.7, dominion: 0.9, craft: 0.2, nature: 0.2, survival: 0.95 },
    architecture: "lair",
    techAffinity: 0.1
  },
  {
    id: 16,
    key: "balrogs",
    name: "Balrog",
    plural: "Balrogs",
    nameBaseId: "infernal",
    category: "rare_individual",
    lifespanYears: 9999,
    maturityYears: 0,
    fertilityRate: 0,
    baseMortality: 0.0001,
    foodNeed: 0,
    waterNeed: 0,
    diet: "magical",
    elevationRange: [50, 100],
    preferredTemp: [-20, 60],
    preferredMoisture: [0, 15],
    skills: { farming: 0, mining: 0, forestry: 0, craft: 0.6, war: 2.0, lore: 1.2, seafaring: 0, stealth: 0.7 },
    values: { honor: 0.2, wealth: 0.3, kin: 0.0, lore: 0.4, dominion: 1.0, craft: 0.2, nature: 0.0, survival: 0.8 },
    architecture: "lair",
    techAffinity: 0.0
  },
  {
    id: 17,
    key: "nazgul",
    name: "Ringwraith",
    plural: "Nazgûl",
    nameBaseId: "dark-elven",
    category: "rare_individual",
    lifespanYears: 9999,
    maturityYears: 0,
    fertilityRate: 0,
    baseMortality: 0.0001,
    foodNeed: 0,
    waterNeed: 0,
    diet: "magical",
    elevationRange: [20, 90],
    preferredTemp: [-15, 35],
    preferredMoisture: [0, 25],
    skills: { farming: 0, mining: 0, forestry: 0, craft: 0.3, war: 1.9, lore: 1.4, seafaring: 0.5, stealth: 1.8 },
    values: { honor: 0.1, wealth: 0.5, kin: 0.1, lore: 0.8, dominion: 1.0, craft: 0.1, nature: 0.0, survival: 0.7 },
    architecture: "spire",
    techAffinity: 0.3
  },
  {
    id: 18,
    key: "wizards",
    name: "Wizard",
    plural: "Wizards",
    nameBaseId: "quenya",
    category: "rare_individual",
    lifespanYears: 9999,
    maturityYears: 0,
    fertilityRate: 0,
    baseMortality: 0.0002,
    foodNeed: 0.5,
    waterNeed: 0.5,
    diet: "magical",
    elevationRange: [20, 90],
    preferredTemp: [-10, 30],
    preferredMoisture: [2, 25],
    skills: { farming: 0.2, mining: 0.2, forestry: 0.8, craft: 1.2, war: 1.5, lore: 2.0, seafaring: 0.8, stealth: 1.2 },
    values: { honor: 0.7, wealth: 0.25, kin: 0.3, lore: 1.0, dominion: 0.35, craft: 0.6, nature: 0.75, survival: 0.5 },
    architecture: "spire",
    techAffinity: 2.0
  }
];

/** Apply a swappable NamePack without touching simulation code */
export function applyNamePack(peoples: readonly PeopleDef[], pack: NamePack): PeopleDef[] {
  return peoples.map(p => {
    const override = pack.peoples[p.key];
    return override ? { ...p, name: override.name, plural: override.plural } : { ...p };
  });
}

export const PEOPLE_BY_ID = new Map<number, PeopleDef>(DEFAULT_PEOPLES.map(p => [p.id, p]));
export const NATION_PEOPLES = DEFAULT_PEOPLES.filter(p => p.category === "nation");
export const RARE_PEOPLES = DEFAULT_PEOPLES.filter(p => p.category === "rare_individual");
