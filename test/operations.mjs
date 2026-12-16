import { BUILDINGS, UNITS, UPGRADES } from '../src/config.js';

export function createOperations(world, ai) {
  const issue = command => world.issueCommand('player', command);

  function defend(reserve = 0) {
    const factory = world.buildingsOf('player').find(building => building.type === 'factory');
    if (factory && factory.queue.length < 2 && world.credits.player > 900 && world.credits.player >= reserve + UNITS.cheetah.cost) {
      issue({ type: 'produce', item: 'cheetah' });
    }
    const idle = world.unitsOf('player').filter(unit => unit.type === 'cheetah' && unit.order?.type === 'idle');
    if (idle.length >= 2) issue({ type: 'hold', ids: idle.map(unit => unit.id) });
  }

  function waitFor(ready, limit, reserve = 0) {
    for (let tick = 0; tick < limit && !world.winner && !ready(); tick++) {
      world.tick();
      ai.tick();
      defend(reserve);
      world.events.length = 0;
    }
    return ready();
  }

  function produce(item, position) {
    const { cost } = BUILDINGS[item] || UPGRADES[item];
    if (!waitFor(() => world.credits.player >= cost, 15000, cost) || !issue({ type: 'produce', item })) return false;
    if (UPGRADES[item]) return waitFor(() => world.upgrades.player.owned.has(item), 3600);
    if (!waitFor(() => world.sides.player.placing === item, 6000)) return false;
    return issue(position ? { type: 'build', ...position } : { type: 'placeNearBase' });
  }

  return { defend, produce };
}
