// Creature sprites, keyed by codex card id. Drawn by art/render_creatures.py.
import moonJellyfish from '../art/out/creature-moon-jellyfish.webp';
import barreleye from '../art/out/creature-barreleye.webp';
import anglerfish from '../art/out/creature-humpback-anglerfish.webp';
import gulperEel from '../art/out/creature-gulper-eel.webp';
import tripodfish from '../art/out/creature-tripodfish.webp';
import dumbo from '../art/out/creature-dumbo-octopus.webp';
import seaPig from '../art/out/creature-sea-pig.webp';
import snailfish from '../art/out/creature-mariana-snailfish.webp';
import xenophyophore from '../art/out/creature-xenophyophore.webp';
import amphipod from '../art/out/creature-supergiant-amphipod.webp';

export const CREATURE_ART: Readonly<Record<string, string>> = {
  'moon-jellyfish': moonJellyfish,
  'barreleye': barreleye,
  'humpback-anglerfish': anglerfish,
  'gulper-eel': gulperEel,
  'tripodfish': tripodfish,
  'dumbo-octopus': dumbo,
  'sea-pig': seaPig,
  'mariana-snailfish': snailfish,
  'xenophyophore': xenophyophore,
  'supergiant-amphipod': amphipod,
};
