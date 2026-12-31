import type { PrecisionBreakdown } from "./precision";

export type NozzleType = "fan" | "narrow" | "soap";

export type JobType = "wall" | "item";

export type SurfaceTheme =
  | "patio"
  | "diner"
  | "bench"
  | "skate"
  | "bakery"
  | "clock"
  | "greenhouse"
  | "carousel";

export type ItemSubject =
  | "hydrant"
  | "mailbox"
  | "scooter"
  | "camper"
  | "arcade"
  | "tractor"
  | "rocket"
  | "statue"
  | "lighthouse"
  | "phonebooth"
  | "foodtruck"
  | "gumball"
  | "dino"
  | "fountain"
  | "tugboat"
  | "locomotive";

export type ItemCategory = "Everyday Object" | "Vehicle" | "Statue & Monument";

export interface ItemFidelityConfig {
  /** UV grime canvas resolution per part (e.g. 48 or 64) */
  grimeResolution: number;
  /** Radial/curve segments for procedural 3D meshes */
  geometrySegments: number;
  /** Cap devicePixelRatio to keep frame rate smooth on mid-range phones */
  pixelRatioCap: number;
  /** Raw visible-texel threshold (0-100) that completes the item */
  cleanTargetPercent: number;
}

export interface JobDefinition {
  id: string;
  index: number;
  jobType: JobType;
  title: string;
  client: string;
  location: string;
  theme: SurfaceTheme;
  itemSubject?: ItemSubject;
  itemCategory?: ItemCategory;
  itemFidelity?: ItemFidelityConfig;
  grimeLabel: string;
  grimeColor: [number, number, number];
  heavyGrimeColor: [number, number, number];
  accentColor: string;
  brief: string;
  completionQuote: string;
  difficulty: "Light" | "Medium" | "Heavy" | "Deep Clean";
  heavyRatio: number; // 0.15 - 0.65 proportion of stubborn grime
  /** When true, thick baked-on grime layers resist plain water until pre-treated with Soap Foam */
  requiresSoap?: boolean;
  /** Proportion (0.25 - 0.60) of thick caked patches requiring soap foam */
  soapRatio?: number;
  seed: number;
  isDaily?: boolean;
  dailyDateKey?: string;
}

export interface JobRecord {
  completedAt: string;
  bestSeconds: number;
  efficiency: number; // 1 - 100
  completions: number;
  /** Detailed precision breakdown saved on completion (undefined for legacy pre-update scores) */
  precisionBreakdown?: PrecisionBreakdown;
}

export interface InProgressRecord {
  percent: number;
  elapsedSeconds: number;
  updatedAt: string;
  /** Compact serialized partial grime state for multi-sided 3D item jobs */
  grimeSnapshot?: string;
}

export interface PlayerProgress {
  unlockedIndex: number;
  activeJobId: string;
  completedJobs: Record<string, JobRecord>;
  dailyCompleted: Record<string, JobRecord>;
  inProgress: Record<string, InProgressRecord>;
  updatedAt: string;
}

export const STORY_JOBS: JobDefinition[] = [
  {
    id: "patio",
    index: 0,
    jobType: "wall",
    title: "Garden Patio",
    client: "Ms. Gable",
    location: "14 Willow Lane",
    theme: "patio",
    grimeLabel: "Spring Moss & Dust",
    grimeColor: [108, 102, 82],
    heavyGrimeColor: [64, 78, 48],
    accentColor: "#16A34A",
    brief: "Winter left my flagstones buried in moss. Use the Fan nozzle for the dust and Narrow Jet on the thick green patches!",
    completionQuote: "Oh, look at that warm sandstone shine! I'm telling the whole street about JetWash Co.",
    difficulty: "Light",
    heavyRatio: 0.2,
    seed: 1042,
  },
  {
    id: "hydrant",
    index: 1,
    jobType: "item",
    title: "Corner Fire Hydrant",
    client: "Chief Morales",
    location: "Willow & 2nd Ave",
    theme: "patio",
    itemSubject: "hydrant",
    itemCategory: "Everyday Object",
    itemFidelity: {
      grimeResolution: 56,
      geometrySegments: 20,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Road Splash & Rust",
    grimeColor: [112, 92, 74],
    heavyGrimeColor: [74, 48, 34],
    accentColor: "#DC2626",
    brief: "Our corner hydrant is caked in mud on all sides! Spin it around to blast the back nozzles and brass caps clean.",
    completionQuote: "Bright crimson and gleaming brass from every angle! That's curb appeal the whole firehouse noticed.",
    difficulty: "Light",
    heavyRatio: 0.25,
    seed: 1553,
  },
  {
    id: "mailbox",
    index: 2,
    jobType: "item",
    title: "Blue Corner Mailbox",
    client: "Postmaster Kim",
    location: "Main & Oak Corner",
    theme: "patio",
    itemSubject: "mailbox",
    itemCategory: "Everyday Object",
    itemFidelity: {
      grimeResolution: 52,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Tree Sap & Dust",
    grimeColor: [104, 98, 80],
    heavyGrimeColor: [64, 58, 42],
    accentColor: "#2563EB",
    brief: "Maple sap and street dust dulled our classic royal-blue postbox. Wash the arched top, chute flap, and all four legs!",
    completionQuote: "Crisp postal blue and shiny brass! Even the mail carriers are smiling on their morning route.",
    difficulty: "Light",
    heavyRatio: 0.26,
    seed: 1811,
  },
  {
    id: "diner",
    index: 3,
    jobType: "wall",
    title: "Retro Diner Sign",
    client: "Sal",
    location: "Route 9 Diner",
    theme: "diner",
    grimeLabel: "Road Soot & Grease",
    grimeColor: [92, 84, 78],
    heavyGrimeColor: [56, 44, 38],
    accentColor: "#06B6D4",
    brief: "Ms. Gable sent you! My turquoise marquee is coated in highway grime—make the chrome pop before Friday rush.",
    completionQuote: "Now THAT's a neon classic! Free milkshake anytime you roll past Route 9.",
    difficulty: "Light",
    heavyRatio: 0.26,
    seed: 2089,
  },
  {
    id: "scooter",
    index: 4,
    jobType: "item",
    title: "Sal's Delivery Scooter",
    client: "Sal",
    location: "Route 9 Diner Lot",
    theme: "diner",
    itemSubject: "scooter",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 56,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.0,
    },
    grimeLabel: "Rain Mud & Exhaust",
    grimeColor: [104, 94, 82],
    heavyGrimeColor: [58, 48, 40],
    accentColor: "#0D9488",
    brief: "After yesterday's downpour, my mint delivery scooter is splattered from fender to cargo box. Clean every side!",
    completionQuote: "She's sparkling like showroom chrome! Best delivery ride in the county.",
    difficulty: "Medium",
    heavyRatio: 0.3,
    seed: 2647,
  },
  {
    id: "camper",
    index: 5,
    jobType: "item",
    title: "Retro Surf Camper Van",
    client: "Kai & Sunny",
    location: "Boardwalk Lot B",
    theme: "bench",
    itemSubject: "camper",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 52,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.0,
    },
    grimeLabel: "Beach Sand & Salt",
    grimeColor: [116, 104, 84],
    heavyGrimeColor: [70, 58, 44],
    accentColor: "#F97316",
    brief: "A week of coastal road trips coated our coral camper van and rooftop surfboard in salt crust. Make it gleam!",
    completionQuote: "Whoa, that coral-and-cream two-tone is glowing! Ready for the next sunset surf run!",
    difficulty: "Medium",
    heavyRatio: 0.32,
    seed: 2917,
  },
  {
    id: "bench",
    index: 6,
    jobType: "wall",
    title: "Harbor Pier Deck",
    client: "Capt. Okafor",
    location: "Pier 4 Promenade",
    theme: "bench",
    grimeLabel: "Salt Crust & Algae",
    grimeColor: [98, 106, 96],
    heavyGrimeColor: [48, 66, 54],
    accentColor: "#0284C7",
    brief: "High tide plastered the cedar planks and brass cleats with stubborn algae. Blast it back to harbor-day shape.",
    completionQuote: "Shipshape and spotless! Even the brass rivets are gleaming like sunrise on the bay.",
    difficulty: "Medium",
    heavyRatio: 0.32,
    seed: 3157,
  },
  {
    id: "arcade",
    index: 7,
    jobType: "item",
    title: "Starlight Arcade Cabinet",
    client: "Devon",
    location: "Pixel Palace",
    theme: "skate",
    itemSubject: "arcade",
    itemCategory: "Everyday Object",
    itemFidelity: {
      grimeResolution: 52,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Attic Dust & Soda",
    grimeColor: [94, 86, 96],
    heavyGrimeColor: [52, 44, 58],
    accentColor: "#7C3AED",
    brief: "We rescued this vintage arcade cabinet from storage! Spin it around to clean the side art, joystick deck, and marquee.",
    completionQuote: "High score on restoration! The neon purple cabinet looks straight out of 1986.",
    difficulty: "Medium",
    heavyRatio: 0.35,
    seed: 3671,
  },
  {
    id: "skate",
    index: 8,
    jobType: "wall",
    title: "Sunnybrook Ramp",
    client: "Mina & Crew",
    location: "Sunnybrook Park",
    theme: "skate",
    grimeLabel: "Mud & Wheel Scuffs",
    grimeColor: [112, 92, 74],
    heavyGrimeColor: [68, 50, 38],
    accentColor: "#F97316",
    brief: "Rain washed mud right over our newly painted stripes! Clear the deck so the Saturday jam can roll.",
    completionQuote: "Whoa, those colors are blazing again! Best crew in town—we tagged JetWash on our flyers!",
    difficulty: "Medium",
    heavyRatio: 0.36,
    seed: 4211,
  },
  {
    id: "tractor",
    index: 9,
    jobType: "item",
    title: "Vintage Park Tractor",
    client: "Ranger Boone",
    location: "Sunnybrook Shed",
    theme: "patio",
    itemSubject: "tractor",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 52,
      geometrySegments: 16,
      pixelRatioCap: 1.5,
      cleanTargetPercent: 96.0,
    },
    grimeLabel: "Field Clay & Grease",
    grimeColor: [106, 86, 62],
    heavyGrimeColor: [60, 44, 30],
    accentColor: "#CA8A04",
    brief: "Our parade tractor hauled mulch all spring. Rotate around the big rear wheels, cab roof, and exhaust stack to strip the clay!",
    completionQuote: "That sunny yellow hood is blinding! She's officially ready to lead the town parade.",
    difficulty: "Heavy",
    heavyRatio: 0.4,
    seed: 4789,
  },
  {
    id: "bakery",
    index: 10,
    jobType: "wall",
    title: "Brick Bakery Wall",
    client: "Chef Henri",
    location: "Crumb & Crust",
    theme: "bakery",
    grimeLabel: "Chimney Soot & Paste",
    grimeColor: [88, 78, 74],
    heavyGrimeColor: [46, 38, 36],
    accentColor: "#DC2626",
    brief: "Our brick facade caught ten years of oven soot. Take your time—those deep mortar lines need the Narrow Jet.",
    completionQuote: "Magnifique! The brick looks brand new, and the golden wheat crest is glowing again.",
    difficulty: "Heavy",
    heavyRatio: 0.42,
    seed: 5303,
  },
  {
    id: "rocket",
    index: 11,
    jobType: "item",
    title: "Playground Space Rocket",
    client: "Coach Rivera",
    location: "Cosmos Park",
    theme: "clock",
    itemSubject: "rocket",
    itemCategory: "Statue & Monument",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Weather Soot & Rust",
    grimeColor: [98, 92, 86],
    heavyGrimeColor: [56, 48, 44],
    accentColor: "#E11D48",
    brief: "Our retro silver-and-crimson park rocket has weathered decades of storms. Blast every fin, porthole, and the launch pad!",
    completionQuote: "3, 2, 1—spotless! The kids are going to lose their minds seeing it shine like real chrome.",
    difficulty: "Heavy",
    heavyRatio: 0.44,
    seed: 5897,
  },
  {
    id: "clock",
    index: 12,
    jobType: "wall",
    title: "Clocktower Mosaic",
    client: "Mayor Lin",
    location: "Town Square",
    theme: "clock",
    grimeLabel: "Lichen & Coal Dust",
    grimeColor: [94, 96, 86],
    heavyGrimeColor: [50, 56, 44],
    accentColor: "#D97706",
    brief: "The centennial compass mosaic has been hidden under lichen for decades. Reveal every marble inlay for the town festival.",
    completionQuote: "I forgot how breathtaking this stonework is! You've brought the heart of Town Square back to life.",
    difficulty: "Heavy",
    heavyRatio: 0.46,
    seed: 6419,
  },
  {
    id: "statue",
    index: 13,
    jobType: "item",
    title: "Centennial Owl Statue",
    client: "Mayor Lin",
    location: "Town Square Fountain",
    theme: "clock",
    itemSubject: "statue",
    itemCategory: "Statue & Monument",
    itemFidelity: {
      grimeResolution: 56,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Patina Moss & Soot",
    grimeColor: [90, 98, 84],
    heavyGrimeColor: [48, 60, 46],
    accentColor: "#0F766E",
    brief: "Our beloved bronze-and-marble owl monument needs a full 360° restoration before the festival ribbon cutting.",
    completionQuote: "Every feather and marble plinth gleams! The whole square looks a hundred years younger.",
    difficulty: "Deep Clean",
    heavyRatio: 0.48,
    seed: 6997,
  },
  {
    id: "greenhouse",
    index: 14,
    jobType: "wall",
    title: "Botanical Skylight",
    client: "Dr. Patel",
    location: "Conservatory Roof",
    theme: "greenhouse",
    grimeLabel: "Pollen Film & Moss",
    grimeColor: [110, 114, 76],
    heavyGrimeColor: [52, 74, 42],
    accentColor: "#10B981",
    brief: "Thick moss and pollen are blocking sunlight from our rare ferns. Strip the glass crystal clear!",
    completionQuote: "Sunlight is flooding the whole conservatory! The ferns are practically cheering.",
    difficulty: "Deep Clean",
    heavyRatio: 0.5,
    seed: 7523,
  },
  {
    id: "lighthouse",
    index: 15,
    jobType: "item",
    title: "Harbor Mini Lighthouse",
    client: "Capt. Okafor",
    location: "Breakwater Point",
    theme: "bench",
    itemSubject: "lighthouse",
    itemCategory: "Statue & Monument",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 20,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Sea Spray & Barnacles",
    grimeColor: [86, 98, 92],
    heavyGrimeColor: [44, 58, 52],
    accentColor: "#DC2626",
    brief: "Sea spray coated our iconic breakwater lighthouse tower in thick green algae. Spin all the way around to restore the red-and-white stripes!",
    completionQuote: "You can spot those crisp crimson stripes from five miles out at sea! Finest wash on the coast.",
    difficulty: "Deep Clean",
    heavyRatio: 0.52,
    seed: 8111,
  },
  {
    id: "carousel",
    index: 16,
    jobType: "wall",
    title: "Grand Carousel Deck",
    client: "Clara Vance",
    location: "Boardwalk Pavilion",
    theme: "carousel",
    grimeLabel: "Caked Carnival Grime",
    grimeColor: [96, 82, 74],
    heavyGrimeColor: [52, 40, 36],
    accentColor: "#7C3AED",
    brief: "The boardwalk finale! Restoring the sunburst pavilion floor is a classic challenge—make every plank sparkle.",
    completionQuote: "You did it! The pavilion shines like opening night. Ready for our 3D landmark showcase?",
    difficulty: "Deep Clean",
    heavyRatio: 0.55,
    seed: 8641,
  },
  {
    id: "phonebooth",
    index: 17,
    jobType: "item",
    title: "Red Heritage Phone Booth",
    client: "Curator Owen",
    location: "Station Plaza",
    theme: "clock",
    itemSubject: "phonebooth",
    itemCategory: "Everyday Object",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 18,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "City Soot & Rain",
    grimeColor: [94, 88, 86],
    heavyGrimeColor: [52, 46, 46],
    accentColor: "#DC2626",
    brief: "Our classic crimson phone booth at Station Plaza is dulled by exhaust. Spin around to shine the glass panes and domed crown!",
    completionQuote: "Brilliant scarlet from roof to plinth! Tourists are already lining up for photos.",
    difficulty: "Medium",
    heavyRatio: 0.36,
    seed: 9103,
  },
  {
    id: "gumball",
    index: 18,
    jobType: "item",
    title: "Jumbo Retro Gumball",
    client: "Sal",
    location: "Route 9 Diner Lobby",
    theme: "diner",
    itemSubject: "gumball",
    itemCategory: "Everyday Object",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 20,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Syrup Dust & Film",
    grimeColor: [110, 96, 86],
    heavyGrimeColor: [68, 52, 44],
    accentColor: "#E11D48",
    brief: "Found my grandfather's giant cherry-red gumball machine in the storeroom! Polish the globe, chrome chute, and pedestal.",
    completionQuote: "Whoa, that candy globe is crystal clear again! Grab a handful on the house!",
    difficulty: "Medium",
    heavyRatio: 0.38,
    seed: 9421,
  },
  {
    id: "foodtruck",
    index: 19,
    jobType: "item",
    title: "Sunny Taco Truck",
    client: "Chef Rosa",
    location: "Harbor Food Park",
    theme: "skate",
    itemSubject: "foodtruck",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 52,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.0,
    },
    grimeLabel: "Road Dust & Grease",
    grimeColor: [108, 96, 78],
    heavyGrimeColor: [64, 52, 38],
    accentColor: "#F59E0B",
    brief: "Festival weekend left our mango-yellow taco truck coated in stubborn kitchen grease! Coat the dark grease patches with Soap Foam first, then rinse clean.",
    completionQuote: "¡Qué brillo! The sunniest food truck on the pier is open for lunch!",
    difficulty: "Heavy",
    heavyRatio: 0.46,
    requiresSoap: true,
    soapRatio: 0.34,
    seed: 9817,
  },
  {
    id: "dino",
    index: 20,
    jobType: "item",
    title: "Museum T-Rex Statue",
    client: "Dr. Patel",
    location: "Science Park Lawn",
    theme: "greenhouse",
    itemSubject: "dino",
    itemCategory: "Statue & Monument",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.0,
    },
    grimeLabel: "Baked Tree Sap & Moss",
    grimeColor: [96, 102, 80],
    heavyGrimeColor: [50, 62, 42],
    accentColor: "#16A34A",
    brief: "Years of thick pine sap and mud hardened onto Rex! Lather the stubborn tar-like patches with Soap Foam before rinsing every side.",
    completionQuote: "Roaringly spotless! The field-trip kids are going to cheer when they see Rex gleaming.",
    difficulty: "Heavy",
    heavyRatio: 0.5,
    requiresSoap: true,
    soapRatio: 0.38,
    seed: 10243,
  },
  {
    id: "fountain",
    index: 21,
    jobType: "item",
    title: "Plaza Tiered Fountain",
    client: "Mayor Lin",
    location: "Grand Civic Plaza",
    theme: "clock",
    itemSubject: "fountain",
    itemCategory: "Statue & Monument",
    itemFidelity: {
      grimeResolution: 56,
      geometrySegments: 20,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.5,
    },
    grimeLabel: "Mineral Scale & Algae",
    grimeColor: [92, 104, 96],
    heavyGrimeColor: [46, 62, 54],
    accentColor: "#0284C7",
    brief: "Thick mineral crust has locked onto Civic Plaza's marble tiers! Dissolve the hardened scale with Soap Foam first, then blast it sparkling.",
    completionQuote: "Magnificent! Every marble tier sparkles in the sun—JetWash Co. is officially a town legend!",
    difficulty: "Deep Clean",
    heavyRatio: 0.54,
    requiresSoap: true,
    soapRatio: 0.42,
    seed: 10711,
  },
  {
    id: "garage_pit",
    index: 22,
    jobType: "wall",
    title: "Garage Grease Bay",
    client: "Mechanic Sal",
    location: "88 Axle Way",
    theme: "skate",
    grimeLabel: "Baked Motor Oil & Tar",
    grimeColor: [78, 74, 70],
    heavyGrimeColor: [32, 30, 34],
    accentColor: "#EA580C",
    brief: "Decades of burnt motor oil won't budge with plain water! Coat every slick dark patch with Soap Foam to break the grease, then rinse.",
    completionQuote: "I forgot these bay tiles were even painted! That soap degreaser worked miracles.",
    difficulty: "Deep Clean",
    heavyRatio: 0.58,
    requiresSoap: true,
    soapRatio: 0.48,
    seed: 11213,
  },
  {
    id: "tugboat",
    index: 23,
    jobType: "item",
    title: "Harbor Diesel Tugboat",
    client: "Captain Briggs",
    location: "Pier 9 Drydock",
    theme: "clock",
    itemSubject: "tugboat",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.2,
    },
    grimeLabel: "Diesel Soot & Marine Tar",
    grimeColor: [84, 88, 92],
    heavyGrimeColor: [34, 38, 42],
    accentColor: "#DC2626",
    brief: "Heavy diesel soot and barnacle tar coated our tugboat from keel to smokestack! Pre-treat with Soap Foam on all sides—don't forget the hull bottom!",
    completionQuote: "Shipshape and gleaming! She looks ready for her maiden voyage all over again.",
    difficulty: "Deep Clean",
    heavyRatio: 0.58,
    requiresSoap: true,
    soapRatio: 0.46,
    seed: 11827,
  },
  {
    id: "locomotive",
    index: 24,
    jobType: "item",
    title: "Heritage Steam Engine",
    client: "Curator Owen",
    location: "Railroad Museum Yard",
    theme: "bakery",
    itemSubject: "locomotive",
    itemCategory: "Vehicle",
    itemFidelity: {
      grimeResolution: 54,
      geometrySegments: 16,
      pixelRatioCap: 1.75,
      cleanTargetPercent: 96.2,
    },
    grimeLabel: "Coal Tar & Boiler Soot",
    grimeColor: [74, 72, 70],
    heavyGrimeColor: [28, 26, 28],
    accentColor: "#B91C1C",
    brief: "Our prized vintage locomotive is crusted in baked coal tar! Foam down the boiler, cowcatcher, cab, wheels, and undercarriage before rinsing.",
    completionQuote: "All aboard! That brass bell and crimson cab shine like it's 1924 again!",
    difficulty: "Deep Clean",
    heavyRatio: 0.62,
    requiresSoap: true,
    soapRatio: 0.52,
    seed: 12451,
  },
  {
    id: "foundry_wall",
    index: 25,
    jobType: "wall",
    title: "Old Foundry Smelter Wall",
    client: "Architect Vera",
    location: "Ironworks District",
    theme: "bakery",
    grimeLabel: "Furnace Soot & Slag",
    grimeColor: [72, 68, 66],
    heavyGrimeColor: [26, 24, 28],
    accentColor: "#9333EA",
    brief: "The ultimate Deep Clean! A century of hardened furnace soot coats these heritage bricks. Lather thoroughly with Soap Foam, then blast every last corner.",
    completionQuote: "Unbelievable restoration—the whole Ironworks landmark glows! You've mastered JetWash Co.",
    difficulty: "Deep Clean",
    heavyRatio: 0.65,
    requiresSoap: true,
    soapRatio: 0.56,
    seed: 13099,
  },
];

const DAILY_THEMES: SurfaceTheme[] = [
  "patio",
  "diner",
  "bench",
  "skate",
  "bakery",
  "clock",
  "greenhouse",
  "carousel",
];

const DAILY_ITEM_SUBJECTS: Array<{
  subject: ItemSubject;
  category: ItemCategory;
  title: string;
  accent: string;
}> = [
  { subject: "hydrant", category: "Everyday Object", title: "Market Corner Hydrant", accent: "#DC2626" },
  { subject: "mailbox", category: "Everyday Object", title: "Station Square Mailbox", accent: "#2563EB" },
  { subject: "scooter", category: "Vehicle", title: "Bistro Express Scooter", accent: "#0D9488" },
  { subject: "camper", category: "Vehicle", title: "Coastal Surf Camper", accent: "#F97316" },
  { subject: "arcade", category: "Everyday Object", title: "Retro Starlight Cabinet", accent: "#7C3AED" },
  { subject: "tractor", category: "Vehicle", title: "Orchard Utility Tractor", accent: "#CA8A04" },
  { subject: "rocket", category: "Statue & Monument", title: "Cosmos Park Rocket", accent: "#E11D48" },
  { subject: "statue", category: "Statue & Monument", title: "Library Owl Monument", accent: "#0F766E" },
  { subject: "lighthouse", category: "Statue & Monument", title: "Bayview Mini Lighthouse", accent: "#DC2626" },
  { subject: "phonebooth", category: "Everyday Object", title: "Heritage Red Phone Booth", accent: "#DC2626" },
  { subject: "gumball", category: "Everyday Object", title: "Jumbo Retro Gumball", accent: "#E11D48" },
  { subject: "foodtruck", category: "Vehicle", title: "Harbor Sunny Taco Truck", accent: "#F59E0B" },
  { subject: "dino", category: "Statue & Monument", title: "Science Park T-Rex", accent: "#16A34A" },
  { subject: "fountain", category: "Statue & Monument", title: "Civic Plaza Fountain", accent: "#0284C7" },
  { subject: "tugboat", category: "Vehicle", title: "Pier 9 Harbor Tugboat", accent: "#DC2626" },
  { subject: "locomotive", category: "Vehicle", title: "Heritage Steam Engine", accent: "#B91C1C" },
];

const DAILY_TITLES = [
  "Maple Courtyard Tiles",
  "Harborfront Marquee",
  "Old Mill Boardwalk",
  "Riverwalk Skate Slab",
  "Bistro Brick Terrace",
  "Observatory Sundial",
  "Orchid Atrium Glass",
  "Starlight Pavilion Deck",
];

const DAILY_CLIENTS = [
  "Neighbor Theo",
  "Auntie Bea",
  "Coach Rivera",
  "Florist Jun",
  "Baker Nadia",
  "Curator Owen",
  "Skipper Jules",
  "Mayor Lin",
];

export function hashString(input: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function next() {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createDailyJob(dateKey: string): JobDefinition {
  const seed = hashString(`jetwash-daily-${dateKey}`);
  const rng = mulberry32(seed);
  const isItemDay = rng() < 0.8;
  const client = DAILY_CLIENTS[Math.floor(rng() * DAILY_CLIENTS.length)] ?? "Town Resident";
  const heavyRatio = 0.28 + rng() * 0.24;

  if (isItemDay) {
    const pick = DAILY_ITEM_SUBJECTS[Math.floor(rng() * DAILY_ITEM_SUBJECTS.length)]!;
    return {
      id: `daily:${dateKey}`,
      index: -1,
      jobType: "item",
      title: `Daily: ${pick.title}`,
      client,
      location: `Daily 3D Wash · ${dateKey}`,
      theme: "patio",
      itemSubject: pick.subject,
      itemCategory: pick.category,
      itemFidelity: {
        grimeResolution: 52,
        geometrySegments: 18,
        pixelRatioCap: 1.75,
        cleanTargetPercent: 96.0,
      },
      grimeLabel: "Daily 360° Grime",
      grimeColor: [104, 94, 80],
      heavyGrimeColor: [56, 48, 38],
      accentColor: pick.accent,
      brief: `Today's 3D rush order from ${client}! Rotate to clean all sides and post your daily score.`,
      completionQuote: `Spotless from every angle! ${client} left a 5-star review for JetWash Co.`,
      difficulty: heavyRatio > 0.44 ? "Heavy" : "Medium",
      heavyRatio,
      seed,
      isDaily: true,
      dailyDateKey: dateKey,
    };
  }

  const themeIdx = Math.floor(rng() * DAILY_THEMES.length);
  const theme = DAILY_THEMES[themeIdx] ?? "patio";
  const title = DAILY_TITLES[themeIdx] ?? "Daily Courtyard";
  const wallJobs = STORY_JOBS.filter((j) => j.jobType === "wall");
  const baseJob = wallJobs[themeIdx % wallJobs.length] ?? STORY_JOBS[0];

  return {
    id: `daily:${dateKey}`,
    index: -1,
    jobType: "wall",
    title: `Daily: ${title}`,
    client,
    location: `Daily Wash · ${dateKey}`,
    theme,
    grimeLabel: "Daily Grime Blend",
    grimeColor: baseJob.grimeColor,
    heavyGrimeColor: baseJob.heavyGrimeColor,
    accentColor: "#0284C7",
    brief: `Today's neighborhood rush order from ${client}! Same layout for everyone today—clean it crisp and post your score.`,
    completionQuote: `Spotless work on today's wash! ${client} left a 5-star review for JetWash Co.`,
    difficulty: heavyRatio > 0.44 ? "Heavy" : "Medium",
    heavyRatio,
    seed,
    isDaily: true,
    dailyDateKey: dateKey,
  };
}

export function getDefaultProgress(): PlayerProgress {
  return {
    unlockedIndex: 0,
    activeJobId: STORY_JOBS[0].id,
    completedJobs: {},
    dailyCompleted: {},
    inProgress: {},
    updatedAt: new Date(0).toISOString(),
  };
}

export function mergeProgress(a: PlayerProgress, b: PlayerProgress): PlayerProgress {
  const completedJobs: Record<string, JobRecord> = { ...a.completedJobs };
  for (const [jobId, rec] of Object.entries(b.completedJobs)) {
    const existing = completedJobs[jobId];
    if (!existing) {
      completedJobs[jobId] = rec;
    } else {
      const pickIncomingPrecision =
        rec.completedAt > existing.completedAt
          ? Boolean(rec.precisionBreakdown) || !existing.precisionBreakdown
          : !existing.precisionBreakdown && Boolean(rec.precisionBreakdown);
      completedJobs[jobId] = {
        completedAt:
          rec.completedAt > existing.completedAt ? rec.completedAt : existing.completedAt,
        bestSeconds: Math.min(existing.bestSeconds, rec.bestSeconds),
        efficiency: pickIncomingPrecision ? rec.efficiency : existing.efficiency,
        completions: Math.max(existing.completions, rec.completions),
        ...(pickIncomingPrecision
          ? rec.precisionBreakdown
            ? { precisionBreakdown: rec.precisionBreakdown }
            : {}
          : existing.precisionBreakdown
            ? { precisionBreakdown: existing.precisionBreakdown }
            : {}),
      };
    }
  }

  const dailyCompleted: Record<string, JobRecord> = { ...a.dailyCompleted };
  for (const [dateKey, rec] of Object.entries(b.dailyCompleted)) {
    const existing = dailyCompleted[dateKey];
    if (!existing) {
      dailyCompleted[dateKey] = rec;
    } else {
      const pickIncomingPrecision =
        rec.completedAt > existing.completedAt
          ? Boolean(rec.precisionBreakdown) || !existing.precisionBreakdown
          : !existing.precisionBreakdown && Boolean(rec.precisionBreakdown);
      dailyCompleted[dateKey] = {
        completedAt:
          rec.completedAt > existing.completedAt ? rec.completedAt : existing.completedAt,
        bestSeconds: Math.min(existing.bestSeconds, rec.bestSeconds),
        efficiency: pickIncomingPrecision ? rec.efficiency : existing.efficiency,
        completions: Math.max(existing.completions, rec.completions),
        ...(pickIncomingPrecision
          ? rec.precisionBreakdown
            ? { precisionBreakdown: rec.precisionBreakdown }
            : {}
          : existing.precisionBreakdown
            ? { precisionBreakdown: existing.precisionBreakdown }
            : {}),
      };
    }
  }

  const inProgress: Record<string, InProgressRecord> = { ...a.inProgress };
  for (const [jobId, rec] of Object.entries(b.inProgress)) {
    const existing = inProgress[jobId];
    if (!existing || rec.updatedAt > existing.updatedAt) {
      inProgress[jobId] = rec;
    }
  }

  let derivedUnlocked = Math.max(a.unlockedIndex, b.unlockedIndex);
  for (const job of STORY_JOBS) {
    if (completedJobs[job.id] && job.index + 1 > derivedUnlocked) {
      derivedUnlocked = Math.min(STORY_JOBS.length - 1, job.index + 1);
    }
  }

  const newer = b.updatedAt >= a.updatedAt ? b : a;
  return {
    unlockedIndex: Math.min(STORY_JOBS.length - 1, Math.max(0, derivedUnlocked)),
    activeJobId: newer.activeJobId || STORY_JOBS[0].id,
    completedJobs,
    dailyCompleted,
    inProgress,
    updatedAt: newer.updatedAt,
  };
}

export function computeDailyScore(seconds: number, efficiency: number): number {
  const clampedSec = Math.max(5, Math.min(3600, Math.round(seconds)));
  const speedBonus = Math.max(0, Math.round(600 - clampedSec * 3.5));
  const effBonus = Math.round(Math.max(0, Math.min(100, efficiency)) * 4);
  return 500 + speedBonus + effBonus;
}
