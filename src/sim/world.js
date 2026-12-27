// Red Alert L4 Simulation World Public Facade Barrel
// Keeps 100% API compatibility while eliminating circular imports between World class and mapGen.

export { World } from "./worldCore.js";
export {
  findNearestDeployFootprint,
  createSkirmish,
  applyEliteStart,
  applyApexStart,
} from "./mapGen.js";
