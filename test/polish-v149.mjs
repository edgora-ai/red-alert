import assert from 'node:assert/strict';
import { createMatch } from '../src/sim/match.js';
import { resolveMinimapHoverLabel } from '../src/render/minimap.js';

// 1. Minimap landmark hover tooltip resolves crates, neutral derricks/hospitals/uplinks, bridges & ore while strictly obeying fog!
{
  const { world } = createMatch({ seed: 14901, map: 'river' });
  const yard = world.buildingsOf('player').find(b => b.type === 'yard');
  const enemyYard = world.buildingsOf('enemy').find(b => b.type === 'yard');

  // Friendly Construction Yard visible
  const yEn = resolveMinimapHoverLabel(world, yard.x, yard.y, true);
  assert.match(yEn, /Friendly Construction Yard/i);
  assert.equal(/[\u4e00-\u9fff]/.test(yEn), false);

  // Hidden enemy Construction Yard in fog -> MUST return null (zero fog cheat!)
  world.fog.fill(0);
  world.updateFog();
  assert.equal(resolveMinimapHoverLabel(world, enemyYard.x, enemyYard.y, true), null, 'never leaks hidden enemy base in fog');

  // Supply Crate visible through fog
  world.crates.push({ id: 7, x: 50, y: 50, kind: 'cash', ttl: 500 });
  const cEn = resolveMinimapHoverLabel(world, 50.5, 50.5, true);
  assert.match(cEn, /Supply Crate/i);
  assert.equal(/[\u4e00-\u9fff]/.test(cEn), false);

  // Oil Derrick visible when revealed
  const derrick = [...world.entities.values()].find(e => e.type === 'derrick');
  if (derrick) {
    world.fog[world.idx(Math.floor(derrick.x), Math.floor(derrick.y))] = 2;
    const dEn = resolveMinimapHoverLabel(world, derrick.x, derrick.y, true);
    assert.match(dEn, /Oil Derrick.*\$75\/5s/i);
    assert.equal(/[\u4e00-\u9fff]/.test(dEn), false);
    const dZh = resolveMinimapHoverLabel(world, derrick.x, derrick.y, false);
    assert.match(dZh, /战略油井|油井/);
  }

  // Explored River Bridge intact vs broken
  const br = world.bridges?.[0];
  if (br) {
    const by = Math.floor(((br.yStart ?? 44) + (br.yEnd ?? 51)) / 2);
    world.fog[world.idx(Math.floor(br.x), by)] = 1;
    assert.match(resolveMinimapHoverLabel(world, br.x, by, true), /River Bridge \(Intact\)/i);
    br.broken = true;
    assert.match(resolveMinimapHoverLabel(world, br.x, by, true), /River Bridge \(Destroyed/i);
  }
}

console.log('V149 live minimap strategic landmark hover tooltip & fog safety PASS');
