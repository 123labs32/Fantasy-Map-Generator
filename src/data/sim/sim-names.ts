// Swappable deterministic fantasy name tables for the Living World simulator.
// Edit or replace these arrays to customize all generated character, dynasty, monster, and hero names.

export const PEOPLE_FOUNDER_NAMES: Record<number, readonly string[]> = {
  1: ["Aldric", "Beren", "Cador", "Denethor", "Eadric", "Halbarad", "Isildur", "Rowan", "Theron", "Vaelen"],
  2: ["Aelind", "Celeborn", "Elenwe", "Faelar", "Galadhel", "Luthien", "Maeglin", "Nimloth", "Sylvar", "Thrand"],
  3: ["Balin", "Dain", "Durin", "Fundin", "Gimli", "Kili", "Nori", "Thror", "Torin", "Varek"],
  4: ["Bilbo", "Bram", "Ferdinand", "Meriadoc", "Milo", "Peregrin", "Posy", "Rosie", "Samwise", "Tobias"],
  5: ["Bregalad", "Fangorn", "Finglas", "Fladrif", "Leafshade", "Oakheart", "Quickbeam", "Rootbeard"],
  6: ["Azog", "Bolg", "Gorbag", "Grishnakh", "Shagrat", "Skar", "Snaga", "Ugluk"],
  7: ["Kargath", "Lurtz", "Mauhur", "Raug", "Thrak", "Urzak"],
  8: ["Bitz", "Gnat", "Krak", "Nib", "Skrit", "Snik", "Vex"],
  9: ["Bert", "Crag", "Grum", "Rog", "Thud", "Tom", "William"],
  10: ["Ashfang", "Duskjaw", "Greymaw", "Nighthowl", "Redclaw"],
  11: ["Gwaihir", "Landroval", "Meneldor", "Stormwing", "Thorondor"],
  12: ["Arwen", "Elrond", "Elros", "Lirael", "Thaelon", "Vaelis"],
  13: ["Ghan", "Karu", "Mako", "Taru", "Wose"],
  14: ["Beorn", "Bramwolf", "Grimbern", "Ursak", "Yara"]
};

export const HOUSE_PREFIXES: readonly string[] = [
  "House of the ",
  "Clan ",
  "Line of ",
  "Kindred of ",
  "Order of ",
  "Sept "
];

export const HOUSE_ROOTS: Record<number, readonly string[]> = {
  1: ["Silver Crown", "White Tree", "Golden Horse", "Westmark", "Starfall", "Iron Gate", "Highwatch"],
  2: ["Starlight", "Grey Havens", "Silver Leaf", "Eveningstar", "Golden Wood", "Quiet River"],
  3: ["Ironfoot", "Longbeard", "Broadbeam", "Stonehelm", "Deepdelve", "Firebeard", "Oakenshield"],
  4: ["Baggins", "Brandybuck", "Gamgee", "Took", "Proudfoot", "Burrows", "Greenhand"],
  5: ["Elderwood", "Mossbough", "Deepbrook", "Whispering Ash"],
  6: ["Red Eye", "Iron Jaw", "Black Hand", "Cinder Fang"],
  7: ["White Hand", "Iron Pike", "Ash Banner"],
  8: ["Deep Warren", "Rust Nail", "Cave Eye"],
  9: ["High Crag", "Stone Hide", "Bone Pile"],
  10: ["Frost Pack", "Red Moon", "Hollow Fang"],
  11: ["High Eyrie", "Sky Lord", "Sun Wing"],
  12: ["Twilight", "Sea Star", "Dawnbridge"],
  13: ["Dark Canopy", "Stone Drum", "Amber Mark"],
  14: ["Great Bear", "Birch Hall", "Oak Paw"]
};

export const MONSTER_NAMES: Record<string, readonly string[]> = {
  dragon: ["Ancalagon", "Cindermaw", "Glaurung", "Scatha", "Smaug", "Vaelor", "Verminthrax", "Wyrmfire"],
  sloth_wraith: ["Ashwraith", "Coldveil", "Dreadmarrow", "Gloomshroud", "Nighthollow", "Palehunger"],
  balrog: ["Dreadflame", "Durin's Bane", "Gothmog", "Morgulflame", "Shadowbrand"]
};

export function pickFounderName(peopleId: number, index: number): string {
  const pool = PEOPLE_FOUNDER_NAMES[peopleId] ?? PEOPLE_FOUNDER_NAMES[1];
  return pool[Math.abs(index) % pool.length];
}

export function pickDynastyName(peopleId: number, index: number): string {
  const roots = HOUSE_ROOTS[peopleId] ?? HOUSE_ROOTS[1];
  const prefix = HOUSE_PREFIXES[Math.abs(index) % HOUSE_PREFIXES.length];
  return `${prefix}${roots[Math.abs(index) % roots.length]}`;
}

export function pickMonsterName(kind: string, id: number): string {
  const pool = MONSTER_NAMES[kind] ?? MONSTER_NAMES.dragon;
  return pool[Math.abs(id) % pool.length];
}

export function pickHeroName(id: number): string {
  const peopleId = (Math.abs(id) % 4) + 1;
  return pickFounderName(peopleId, id * 3 + 1);
}
