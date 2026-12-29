import type { Mode } from "../types";
import { build } from "./build";
import { glowTag, headToHead, vault } from "./headToHead";
import { hiddenField, puzzle } from "./puzzle";
import { quest } from "./quest";

const seasonal: Mode[] = [
  vault({ id: "candy", name: "Candy Dash", unit: "candy", box: "basket", group: "Seasonal",
    about: "Autumn edition: grab candy from baskets, and sometimes from your neighbours." }),
  vault({ id: "toys", name: "Toy Workshop", unit: "toy", box: "parcel", group: "Seasonal",
    about: "Winter edition: unwrap parcels of toys and trade places with rivals." }),
  hiddenField({ id: "eggs", name: "Egg Hunt", unit: "egg point", prize: "egg", face: "◉", trap: "mud puddle", group: "Seasonal",
    about: "Spring edition: search the meadow for painted eggs." }),
  glowTag({ id: "treat", name: "Tag or Treat", unit: "treat", shot: "Tag", group: "Seasonal",
    about: "Night edition: sneak up, tag rivals and hide in the shadows." }),
];

export const MODES: Mode[] = [...headToHead, ...build, ...puzzle, ...quest, ...seasonal];
export const modeById = (id: string) => MODES.find(mode => mode.id === id);
