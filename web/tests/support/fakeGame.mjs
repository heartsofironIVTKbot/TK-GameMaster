// A tiny Hearts of Iron IV: a 9 × 7 square world with four countries, one
// mod and a save, all in memory. Small enough to know every right answer.
import { Block } from "../../src/lib/mapReader/block.ts";
import { parseTextString } from "../../src/lib/mapReader/textFormat.ts";

const encoder = new TextEncoder();

/** Path → text or bytes, as the reader's idea of a folder. */
export function memoryFolder(name, files) {
  return {
    name,
    files: Object.keys(files),
    read: async (path) => (typeof files[path] === "string" ? encoder.encode(files[path]) : files[path]),
  };
}

/** Pixels per square of the drawings below. */
export const SQUARE = 10;

/** ~ is sea; every other letter is one province. */
export const WORLD = [
  "~~~~~~~~~",
  "~aabbcc~~",
  "~aabbcc~~",
  "~ddeecc~~",
  "~~~~~~f~~",
  "~g~h~f~~~",
  "~~~~~~~~~",
];

const letters = (rows) => [...new Set(rows.join(""))].sort((a, b) => (a === "~" ? -1 : b === "~" ? 1 : a < b ? -1 : 1));
/** ~ → 1, a → 2, b → 3, … */
export const provinceOf = (letter, rows = WORLD) => letters(rows).indexOf(letter) + 1;
const colorOf = (id) => [id * 20, 255 - id * 9, id * 7];

/** `continents`: letter → its number, when it isn't the first. */
export function definitionCsv(rows = WORLD, continents = {}) {
  const lines = letters(rows).map((letter, index) => {
    const id = index + 1;
    return [id, ...colorOf(id), letter === "~" ? "sea" : "land", "false", "plains", letter === "~" ? 0 : (continents[letter] ?? 1)].join(";");
  });
  return ["0;0;0;0;land;false;unknown;0", ...lines].join("\r\n");
}

export function provincesBmp(rows = WORLD) {
  const width = rows[0].length * SQUARE;
  const height = rows.length * SQUARE;
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const bytes = new Uint8Array(54 + rowSize * height);
  const view = new DataView(bytes.buffer);
  view.setUint16(0, 0x4d42, true);
  view.setUint32(2, bytes.length, true);
  view.setUint32(10, 54, true);
  view.setUint32(14, 40, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(26, 1, true);
  view.setUint16(28, 24, true);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = colorOf(provinceOf(rows[Math.floor(y / SQUARE)][Math.floor(x / SQUARE)], rows));
      // BMP rows run from the bottom up, colors as blue, green, red.
      bytes.set([b, g, r], 54 + (height - 1 - y) * rowSize + x * 3);
    }
  }
  return bytes;
}

/** An uncompressed 32-bit TGA filled with one color. */
export function tga(width, height, [r, g, b, a = 255] = [200, 30, 40]) {
  const bytes = new Uint8Array(18 + width * height * 4);
  bytes[2] = 2;
  bytes[12] = width;
  bytes[14] = height;
  bytes[16] = 32;
  bytes[17] = 8;
  for (let i = 18; i < bytes.length; i += 4) bytes.set([b, g, r, a], i);
  return bytes;
}

const state = (id, owner, provinces, extra = "", resources = "") => `state = {
	id = ${id} name = "STATE_${id}" state_category = town
	provinces = { ${provinces.map((letter) => provinceOf(letter)).join(" ")} }
	resources = { ${resources} }
	history = { ${owner ? `owner = ${owner}` : ""} ${extra} }
}`;

const character = (token, ideology, picture, traits = "") => `${token} = {
	name = ${token}
	portraits = { civilian = { large = "gfx/leaders/${picture}" } }
	country_leader = { ideology = ${ideology} traits = { ${traits} } expire = "1.1.1.1" id = -1 }
}`;

const country = (capital, party, leader, extra = "") => `capital = ${capital}
set_politics = { ruling_party = ${party} last_election = "1932.1.1" elections_allowed = no }
set_popularities = { democratic = 20 fascism = 10 communism = 10 neutrality = 60 }
recruit_character = ${leader}
${extra}`;

/** The base game. Day one: AAA holds 1 and 4, BBB 2, CCC (AAA's puppet) 3
 * and 6, DDD 5; state 7 belongs to nobody. */
export function baseGame(changes = {}) {
  return memoryFolder("Hearts of Iron IV", {
    "map/definition.csv": definitionCsv(),
    "map/provinces.bmp": provincesBmp(),
    "map/continent.txt": "continents = { europe }",
    "history/states/1-One.txt": state(1, "AAA", ["a"], `victory_points = { ${provinceOf("a")} 10 } buildings = { infrastructure = 2 industrial_complex = 4 arms_factory = 2 }`, "steel = 10"),
    "history/states/2-Two.txt": state(2, "BBB", ["b"], "buildings = { industrial_complex = 3 dockyard = 1 }"),
    "history/states/3-Three.txt": state(3, "CCC", ["c"]),
    "history/states/4-Four.txt": state(4, "AAA", ["d"], "1939.1.1 = { owner = BBB }"),
    "history/states/5-Five.txt": state(5, "DDD", ["e"]),
    "history/states/6-Six.txt": state(6, "CCC", ["f"]),
    "history/states/7-Seven.txt": state(7, null, ["g", "h"]),
    "common/country_tags/00_countries.txt": ["AAA", "BBB", "CCC", "DDD"].map((tag) => `${tag} = "countries/${tag}.txt"`).join("\n"),
    "common/countries/AAA.txt": "color = rgb { 200 40 40 }",
    "common/countries/BBB.txt": "color = { 40 60 200 }",
    "common/countries/CCC.txt": "color = { 10 200 10 }",
    "common/countries/DDD.txt": "color = { 42 62 203 }",
    "common/ideologies/00_ideologies.txt": `ideologies = {
	democratic = { types = { conservatism = { } } color = { 0 0 255 } }
	fascism = { types = { nazism = { } } color = { 150 75 0 } }
	communism = { types = { stalinism = { } } color = { 255 0 0 } }
	neutrality = { types = { despotism = { } } color = { 124 124 124 } }
}`,
    "common/idea_tags/00_idea.txt": "idea_categories = { country = { type = national_spirit } economy = { slot = economy } }",
    "common/ideas/spirits.txt": `ideas = {
	country = {
		proud_nation = { picture = proud modifier = { stability_factor = 0.1 war_support_factor = -0.05 } }
		copied_idea_fix = { modifier = { political_power_gain = 0.1 } }
	}
	economy = {
		law = yes
		civilian_economy = { default = yes modifier = { consumer_goods_factor = 0.3 } }
	}
}`,
    "common/autonomous_states/puppet.txt": "autonomy_state = { id = autonomy_puppet is_puppet = yes use_overlord_color = yes }",
    "common/bookmarks/36.txt": 'bookmarks = { bookmark = { name = "THE_START" date = 1936.1.1.12 default = yes } bookmark = { name = "LATER" date = 1939.8.14.12 } }',
    "common/characters/all.txt": `characters = {
	${character("AAA_boss", "despotism", "aaa/boss.dds", "iron_will")}
	${character("BBB_boss", "despotism", "bbb/boss.dds")}
	${character("CCC_boss", "despotism", "ccc/boss.dds")}
}`,
    "common/country_leader/traits.txt": "leader_traits = { iron_will = { stability_factor = 0.05 } }",
    "common/defines/00_defines.lua": "NDefines = { NCountry = { BASE_STABILITY_PARTY_POPULARITY_FACTOR = 0.15, -- a comment\n WAR_SUPPORT_TENSION_IMPACT = 0.4 } }",
    "history/countries/AAA - Alpha.txt": country(1, "neutrality", "AAA_boss", `set_stability = 0.5 set_war_support = 0.4 add_ideas = proud_nation
if = {
	limit = { has_start_date > 1938.1.1 }
	set_stability = 0.9
	else = { set_war_support = 0.3 }
}
set_autonomy = { target = CCC autonomous_state = autonomy_puppet }`),
    "history/countries/BBB - Beta.txt": country(2, "neutrality", "BBB_boss"),
    "history/countries/CCC - Gamma.txt": country(3, "neutrality", "CCC_boss"),
    "history/countries/DDD - Delta.txt": country(5, "neutrality", "DDD_nobody"),
    "localisation/english/all_l_english.yml": `\ufeffl_english:
 AAA:0 "Alpha"
 AAA_neutrality:0 "Kingdom of $AAA$"
 BBB_neutrality:0 "Free State"
 CCC_neutrality:0 "§RFree§! State"
 DDD:0 "Delta"
 AAA_boss:0 "King Alf"
 BBB_boss:0 "Bo Beta"
 CCC_boss:0 "Cee Gamma"
 neutrality:0 "Non-Aligned"
 democratic:0 "Democratic"
 proud_nation:0 "Proud Nation"
 proud_nation_desc:0 "We are\\nproud."
 copied_idea:0 "Copied Idea"
 iron_will:0 "Iron Will"
`,
    "interface/ideas.gfx": 'spriteTypes = { spriteType = { name = "GFX_idea_proud" texturefile = "gfx\\\\interface\\\\ideas\\\\proud.tga" } }',
    // Listed as .tga above, but the mod only ships a .dds: the game copes.
    "gfx/interface/ideas/proud.dds": tga(4, 4),
    "gfx/flags/AAA_neutrality.tga": tga(82, 52),
    "gfx/flags/BBB.tga": tga(82, 52),
    "gfx/flags/CCC.tga": tga(82, 52),
    "gfx/leaders/aaa/boss.dds": tga(4, 4),
    "gfx/leaders/bbb/boss.dds": tga(4, 4),
    ...changes,
  });
}

const saveCharacter = (id, token, picture, ideology = "despotism", traits = "") => `character={
	id={ id=${id} type=73 } token="${token}" name="${token}"
	portraits={ civilian={ large="gfx/leaders/${picture}" } }
	country_leaders={ country_leader={ ideology=${ideology} traits={ ${traits} } } }
}`;

const saveCountry = (tag, capital, leader, extra = "") => `${tag}={
	capital=${capital} stability=0.50000 war_support=0.40000 original_tag="${tag}"
	politics={
		ruling_party=neutrality
		parties={
			neutrality={ popularity=60.00000 country_leader={ { ideology=despotism character={ id=${leader} type=73 } } } }
			democratic={ popularity=40.00000 }
		}
		${extra.includes("ideas=") ? "" : "ideas={ civilian_economy }"}
		${extra}
	}
}`;

/** A game played for a while: AAA took BBB's land; state 7 is still empty. */
export function saveText({ mods = [], owners = {}, countries = "" } = {}) {
  const owner = { 1: "AAA", 2: "AAA", 3: "CCC", 4: "AAA", 5: "DDD", 6: "CCC", 7: "---", ...owners };
  return `HOI4txt
player="AAA"
date="1938.4.21.20"
version="Test v1.19.3.0"
mods={ ${mods.map((mod) => `"${mod}"`).join(" ")} }
states={
${Object.entries(owner).map(([id, tag]) => `	${id}={ owner="${tag}" controller="${tag}" buildings={ industrial_complex={ level=${id} } } }`).join("\n")}
}
countries={
${saveCountry("AAA", 1, 11, "ideas={ proud_nation civilian_economy }")}
${saveCountry("BBB", 2, 12)}
${saveCountry("CCC", 3, 13)}
${saveCountry("DDD", 5, 14)}
${countries}
}
character_manager={ historical={
${saveCharacter(11, "AAA_boss", "aaa/boss.dds", "despotism", "iron_will")}
${saveCharacter(12, "BBB_boss", "bbb/boss.dds")}
${saveCharacter(13, "CCC_boss", "ccc/boss.dds")}
} }
checksum="0123456789abcdef"`;
}

const afterHeader = (text) => parseTextString(text.slice(text.indexOf("\n") + 1));
const wordsIn = (block) => [...block.entries()].flatMap(([key, value]) => [key, ...(value instanceof Block ? wordsIn(value) : [])]);
/** Made-up codes for the words of the test save, not the game's own. */
const TOKEN_OF = new Map([...new Set(wordsIn(afterHeader(saveText())))].filter((word) => /^[a-z_]+$/.test(word)).map((word, index) => [word, 20000 + index]));
export const TEST_CODES = Object.fromEntries([...TOKEN_OF].map(([word, token]) => [token, word]));

/** The same save the way the game writes it by default: as numbers. */
export function toBinary(text) {
  const out = [...encoder.encode("HOI4bin")];
  const u16 = (value) => out.push(value & 255, value >> 8);
  const u32 = (value) => out.push(value & 255, (value >> 8) & 255, (value >> 16) & 255, (value >>> 24) & 255);
  const word = (value) => {
    if (TOKEN_OF.has(value)) return u16(TOKEN_OF.get(value));
    const bytes = encoder.encode(value);
    u16(0x000f);
    u16(bytes.length);
    out.push(...bytes);
  };
  const write = (block) => {
    for (const [key, value] of block.entries()) {
      if (key !== null) {
        if (/^\d+$/.test(key)) {
          u16(0x000c);
          u32(Number(key));
        } else word(key);
        u16(1);
      }
      if (value instanceof Block) {
        u16(3);
        write(value);
        u16(4);
      } else if (key === "date") {
        const [year, month, day, hour] = value.split(".").map(Number);
        const days = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31].slice(0, month - 1).reduce((sum, days) => sum + days, day - 1);
        u16(0x000c);
        u32(((year + 5000) * 365 + days) * 24 + hour);
      } else if (/^\d+$/.test(value)) {
        u16(0x000c);
        u32(Number(value));
      } else if (/^\d+\.\d{5}$/.test(value)) {
        u16(0x000d);
        u32(Math.round(Number(value) * 100000));
        u32(0);
      } else word(value);
    }
  };
  write(afterHeader(text));
  return new Uint8Array(out);
}

export const toBytes = (text) => encoder.encode(text);
