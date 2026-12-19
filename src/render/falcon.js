import * as THREE from '../../vendor/three.module.min.js';
import { PAINT_HEX } from '../sim/roster.js';
import { armorPbr } from './textures.js';

// 截面沿 +X 排列：[纵向位置、中心高度、侧移、半高、半宽]。同一活动部件的蒙皮合并为一次绘制。
export class Shell {
  constructor() {
    this.vertices = [];
    this.colors = [];
  }

  panel(color, sections) {
    const c = new THREE.Color(color);
    const face = (a, b, d) => {
      this.vertices.push(...a, ...b, ...d);
      for (let i = 0; i < 3; i++) this.colors.push(c.r, c.g, c.b);
    };
    let prev;
    for (const [x, y, z, h, w] of sections) {
      const edge = [[1, .58], [.56, 1], [-.56, 1], [-1, .58], [-1, -.58], [-.56, -1], [.56, -1], [1, -.58]]
        .map(([a, b]) => [x, y + h * a, z + w * b]);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        if (prev) {
          face(prev[i], prev[j], edge[j]);
          face(prev[i], edge[j], edge[i]);
        } else face([x, y, z], edge[j], edge[i]);
      }
      prev = edge;
    }
    const end = sections[sections.length - 1].slice(0, 3);
    for (let i = 0; i < 8; i++) face(end, prev[i], prev[(i + 1) % 8]);
  }

  mesh(lit = false) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3));
    geo.computeVertexNormals();
    // 按面法线主轴做盒式 UV 投影，让所有装甲板自动承载微面板法线与拉丝磨损粗糙度
    const pos = geo.attributes.position, norm = geo.attributes.normal;
    const uvs = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ax = Math.abs(norm.getX(i)), ay = Math.abs(norm.getY(i)), az = Math.abs(norm.getZ(i));
      if (ay >= ax && ay >= az) { uvs[i * 2] = x * 1.15; uvs[i * 2 + 1] = z * 1.15; }
      else if (ax >= az) { uvs[i * 2] = z * 1.15; uvs[i * 2 + 1] = y * 1.15; }
      else { uvs[i * 2] = x * 1.15; uvs[i * 2 + 1] = y * 1.15; }
    }
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    const armor = !lit ? armorPbr() : null;
    const m = new THREE.Mesh(geo, lit
      ? new THREE.MeshBasicMaterial({ vertexColors: true })
      : new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: armor ? 0.82 : 0.36,
          metalness: 0.48,
          normalMap: armor?.normalMap ?? null,
          normalScale: new THREE.Vector2(0.42, 0.42),
          roughnessMap: armor?.roughnessMap ?? null,
          envMapIntensity: 0.95,
        }));
    m.castShadow = !lit;
    m.receiveShadow = !lit;
    return m;
  }
}

const steel = 0x8095a7, ink = 0x101b2c, carbon = 0x293950, amber = 0xff9725;

export function falcon(side) {
  const g = new THREE.Group();
  const blue = side === 'player';
  const ivory = blue ? 0xe4edf2 : side === 'enemy' ? 0xd53124 : PAINT_HEX[side];
  const paint = blue ? 0x1677ee : side === 'enemy' ? 0x4b1a25 : ink;
  const light = new THREE.Color(blue ? 0x29eaff : side === 'enemy' ? 0xff461a : PAINT_HEX[side]).multiplyScalar(3);
  const hull = new Shell(), lights = new Shell();
  hull.panel(carbon, [[-1.06, .08, 0, .12, .17], [-.44, .12, 0, .25, .37], [.2, .09, 0, .29, .35], [1.04, .04, 0, .07, .1]]);
  hull.panel(paint, [[-.82, .3, 0, .08, .14], [-.42, .39, 0, .11, .23], [.18, .38, 0, .07, .18], [.53, .24, 0, .04, .09]]);
  hull.panel(ink, [[-.26, .43, 0, .015, .12], [.03, .42, 0, .135, .2], [.33, .36, 0, .115, .21], [.74, .21, 0, .03, .12]]);
  hull.panel(0x167da1, [[-.13, .49, 0, .016, .1], [.03, .456, 0, .111, .183], [.31, .394, 0, .104, .19], [.665, .245, 0, .032, .118]]);
  hull.panel(ivory, [[.42, .21, 0, .075, .235], [.7, .175, 0, .098, .208], [1.2, .047, 0, .035, .043]]);
  hull.panel(ink, [[.68, .06, 0, .053, .199], [1.17, -.01, 0, .038, .05]]);
  hull.panel(amber, [[1.04, .052, 0, .057, .101], [1.24, .026, 0, .03, .028]]);
  for (let i = 0; i < 6; i++) {
    const x = -.83 + i * .083;
    hull.panel(carbon, [[x, .39 + i * .024, 0, .012, .089], [x + .055, .411 + i * .023, 0, .018, .09]]);
  }
  const fins = [];
  for (const s of [-1, 1]) {
    const part = (color, ...sections) => (color === light ? lights : hull).panel(color, sections.map(([x,y,z,h,w]) => [x,y,s*z,h,w]));
    part(ivory, [-.82,.24,.23,.054,.09], [-.37,.32,.285,.1,.115], [.05,.282,.29,.086,.094], [.73,.145,.183,.07,.084]);
    part(light, [.35,.174,.306,.026,.021], [.72,.119,.248,.027,.018], [.98,.065,.141,.008,.01]);
    part(ink, [-1.28,.145,.465,.157,.139], [-.69,.19,.48,.224,.21], [.26,.07,.384,.116,.081]);
    part(steel, [-1.24,.15,.47,.185,.16], [-1.14,.15,.47,.191,.17]);
    part(light, [-1.31,.15,.47,.113,.1], [-1.21,.15,.47,.132,.11]);
    part(light, [-1.15,.15,.47,.195,.173], [-1.12,.15,.47,.196,.174]);
    part(ivory, [-1.09,.19,.48,.176,.166], [-.64,.22,.505,.237,.206], [-.13,.185,.48,.169,.126], [.33,.081,.395,.039,.056]);
    part(paint, [-.97,.255,.487,.18,.146], [-.7,.32,.5,.16,.172], [-.32,.31,.495,.104,.108], [.22,.175,.423,.022,.03]);
    part(carbon, [-.88,.419,.495,.04,.084], [-.47,.426,.5,.047,.075], [-.26,.37,.48,.013,.058]);
    for (let i = 0; i < 5; i++) {
      const x = -.81 + i * .063;
      part(steel, [x,.471,.5,.016,.06], [x+.027,.474,.5,.01,.06]);
    }
    part(ink, [-.93,-.011,.47,.108,.125], [-.48,-.075,.48,.14,.133], [.38,-.094,.45,.068,.087]);
    part(paint, [-.58,-.085,.53,.093,.113], [-.17,-.126,.52,.112,.096], [.54,-.11,.433,.032,.056]);
    part(light, [-.51,-.106,.643,.012,.008], [.32,-.125,.523,.013,.012]);
    // 后掠尾翼与独立可动的三层翼片
    part(carbon, [-1.42,.902,.785,.059,.025], [-.95,.465,.571,.116,.036], [-.53,.347,.501,.024,.04]);
    part(paint, [-1.43,.971,.79,.018,.025], [-1.24,.817,.73,.13,.033], [-.63,.42,.56,.035,.04]);
    part(ivory, [-1.33,.883,.778,.065,.025], [-1.26,.816,.755,.095,.025]);
    const fin = new THREE.Group(), wing = new Shell(), edge = new Shell();
    fin.position.set(0, .16, .52 * s);
    const plate = (color, ...sections) => (color === light ? edge : wing).panel(color, sections.map(([x,y,z,h,w]) => [x,y,s*z,h,w]));
    plate(ink, [-1.46,.19,.96,.016,.048], [-.86,.03,.475,.066,.446], [-.36,0,.28,.071,.343], [.37,-.061,.03,.029,.094]);
    plate(steel, [-1.38,.207,.956,.017,.039], [-.77,.105,.481,.032,.381], [-.27,.07,.18,.042,.225], [.27,-.009,.025,.02,.065]);
    plate(ivory, [-1.44,.245,1.03,.023,.023], [-.99,.183,.869,.037,.145], [-.32,.11,.413,.068,.209], [.43,-.032,.012,.022,.09]);
    plate(paint, [-1.4,.282,1.034,.014,.022], [-1.04,.241,.874,.021,.093], [-.83,.221,.741,.019,.108]);
    plate(carbon, [-1.41,.229,1.061,.026,.023], [-.83,.126,.943,.03,.063], [.19,-.055,.235,.014,.014]);
    plate(light, [-1.31,.23,1.079,.014,.014], [-.835,.145,1.009,.016,.014], [.09,-.017,.337,.009,.009]);
    plate(paint, [-1.49,.082,.697,.011,.025], [-.93,.09,.487,.043,.136], [-.21,.08,.194,.02,.08]);
    plate(amber, [-1.384,.104,.71,.018,.025], [-1.25,.112,.65,.02,.063]);
    plate(carbon, [-1.43,.093,.39,.024,.014], [-.93,.079,.256,.06,.138], [-.44,.048,.113,.037,.11]);
    plate(light, [-1.39,.099,.408,.012,.015], [-.936,.139,.32,.015,.019]);
    for (let i = 0; i < 3; i++) {
      const x = -.766 + i * .073, z = .653 - i * .048;
      plate(ink, [x,.216-i*.009,z,.008,.09], [x+.032,.212-i*.009,z-.02,.008,.09]);
    }
    fin.add(wing.mesh(), edge.mesh(true));
    fins.push(fin);
  }
  const body = new THREE.Group();
  body.add(hull.mesh(), lights.mesh(true), ...fins);
  g.add(body);
  g.userData.airframe = { body, fins };
  return g;
}

export function animateFalcon(group, time, flying, shield) {
  const { body, fins } = group.userData.airframe;
  body.position.y = .58 + Math.sin(time * 2.3) * .047;
  body.rotation.z = (flying ? -.075 : .015) + Math.cos(time * 1.8) * .018;
  for (let i = 0; i < 2; i++) {
    const s = i ? 1 : -1;
    fins[i].rotation.x = s * ((shield ? -.48 : .06) + Math.sin(time * 2.3 - .6) * .068);
    fins[i].rotation.y = s * (flying ? -.13 : .02);
  }
}
