// Central Multi-Game Cartridge Registry
// Single controlled dispatch point for Platform Apps (`apps/*`) and Authoritative Arena Server (`server/`).

import { createCartridgeRegistry } from '../packages/platform-core/cartridgeContract.js';
import { RED_ALERT_CARTRIDGE } from './red-alert/cartridge.js';
import { STAR_RIFT_CARTRIDGE } from './star-rift/cartridge.js';
import { DUNE_RTS_CARTRIDGE } from './dune-rts/cartridge.js';

export const GAME_REGISTRY = createCartridgeRegistry([
  RED_ALERT_CARTRIDGE,
  STAR_RIFT_CARTRIDGE,
  DUNE_RTS_CARTRIDGE,
]);

export function getGameCartridge(gameId = 'red-alert') {
  return GAME_REGISTRY.get(gameId);
}

export function listGameCartridges() {
  return GAME_REGISTRY.list();
}

export function listArenaGameCartridges() {
  return GAME_REGISTRY.listArenaGames();
}
