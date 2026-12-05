// 原创派生实现 / Original project adaptation for the observatory.
// Composition, parametric buffers and GLSL below are project-authored, using the
// supplied, unmodified Three.js r180 API and ASTRO primitives. No mirrored page
// scene code is copied. The supplied local image maps retain their own notices.
// Distances and radii are deliberately compressed for an editorial, wide view.

const SOLAR_NOISE = `
float solarHash(vec3 p) {
  p = fract(p * .3183099 + vec3(.17, .31, .47));
  p *= 17.;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float solarNoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6. - 15.) + 10.);
  return mix(
    mix(mix(solarHash(i), solarHash(i + vec3(1., 0., 0.)), f.x),
        mix(solarHash(i + vec3(0., 1., 0.)), solarHash(i + vec3(1., 1., 0.)), f.x), f.y),
    mix(mix(solarHash(i + vec3(0., 0., 1.)), solarHash(i + vec3(1., 0., 1.)), f.x),
        mix(solarHash(i + vec3(0., 1., 1.)), solarHash(i + vec3(1., 1., 1.)), f.x), f.y), f.z);
}
`;

const SUN_VERTEX = `
varying vec3 vSolarSurface, vSolarNormal, vSolarView;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vSolarSurface = position;
  vSolarNormal = normalMatrix * normal;
  vSolarView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const SUN_FRAGMENT = `
uniform float uTime, uOpacity;
varying vec3 vSolarSurface, vSolarNormal, vSolarView;
${SOLAR_NOISE}
vec2 solarSpot(vec3 p, vec3 center, float radius, float distortion) {
  center = normalize(center);
  vec3 tangent = normalize(cross(vec3(0., 1., 0.), center));
  vec3 bitangent = cross(center, tangent);
  vec2 q = vec2(dot(p - center, tangent), dot(p - center, bitangent)) * vec2(.86, 1.16) / radius;
  float d = length(q), angle = atan(q.y, q.x);
  float penumbra = 1. - smoothstep(.52, 1.14 + .1 * distortion, d);
  float umbra = 1. - smoothstep(.23, .52 + .04 * distortion, d);
  penumbra *= .89 + .11 * sin(angle * 27. + distortion * 5. + d * 17.);
  return vec2(umbra, penumbra) * smoothstep(-.08, .08, dot(p, center));
}
void main() {
  vec3 p = normalize(vSolarSurface);
  float t = uTime * .026;
  // Latitude-dependent advection keeps granules and spot groups in one flow.
  float shear = t * (.72 - .23 * p.y * p.y), cs = cos(shear), sn = sin(shear);
  p.xz = mat2(cs, -sn, sn, cs) * p.xz;
  float cells = solarNoise(p * 4.8 + vec3(0., t * .09, -t * .07));
  float flow = solarNoise(p * 11.7 + vec3(t * .13, 0., t * .11));
  vec3 warp = vec3(cells - .5, flow - .5, cells - flow);
  float grain = solarNoise(p * 58. + warp * 2.4 + vec3(t * .2, -t * .16, 0.));
  float fine = .5;
  #ifndef SOLAR_MOBILE
    fine = solarNoise(p * 137. + warp * 3.1 + vec3(-t * .21, t * .08, t * .19));
  #endif
  // Derivative filtering preserves dark intergranular lanes without distant shimmer.
  float resolved = 1. - smoothstep(.04, .28, fwidth(grain));
  float granules = mix(.52, smoothstep(.24, .73, grain), resolved);
  float lanes = mix(.16, 1. - smoothstep(.22, .39, grain), resolved);
  float fineResolved = 1. - smoothstep(.04, .25, fwidth(fine));
  vec2 spots = solarSpot(p, vec3(.77, .23, .60), .12, flow)
             + solarSpot(p, vec3(.83, .18, .53), .065, cells)
             + solarSpot(p, vec3(-.43, -.29, .85), .087, flow);
  #ifndef SOLAR_MOBILE
    spots += solarSpot(p, vec3(-.34, -.32, .89), .048, cells);
    spots += solarSpot(p, vec3(.18, -.21, -.96), .095, flow);
  #endif
  spots = clamp(spots, 0., 1.);
  float mu = clamp(dot(normalize(vSolarNormal), normalize(vSolarView)), 0., 1.);
  float limb = .37 + .63 * pow(mu, .53);
  vec3 photosphere = mix(vec3(.91, .36, .07), vec3(1.91, 1.28, .57), granules);
  photosphere *= (.94 + .10 * (fine - .5) * fineResolved) * (1. - .25 * lanes);
  photosphere *= .91 + .13 * cells + .07 * flow;
  float faculae = smoothstep(.56, .79, flow) * smoothstep(.47, .72, cells);
  photosphere += vec3(.18, .14, .07) * faculae * (.3 + .7 * pow(1. - mu, 1.6));
  photosphere *= 1. - .47 * spots.y;
  photosphere = mix(photosphere, vec3(.19, .075, .023), spots.x * .88);
  vec3 color = photosphere * limb * mix(vec3(1., .76, .53), vec3(1.), pow(mu, .4));
  gl_FragColor = vec4(color, uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// A view-space billboard retains the sun's actual world scale through every
// ancestor, without relying on a camera, Quaternion or PlaneGeometry export.
const CORONA_VERTEX = `
varying vec2 vSolarQuad;
void main() {
  vec4 center = modelViewMatrix * vec4(0., 0., 0., 1.);
  vec2 worldScale = vec2(length(modelMatrix[0].xyz), length(modelMatrix[1].xyz));
  center.xy += position.xy * worldScale;
  vSolarQuad = uv * 2. - 1.;
  gl_Position = projectionMatrix * center;
}`;

const CORONA_FRAGMENT = `
uniform float uTime, uOpacity, uExtent, uLayer;
varying vec2 vSolarQuad;
float solarArc(float angle, float height, float center, float span, float apex, float time) {
  float a = atan(sin(angle - center), cos(angle - center));
  float u = a / span, arch = sqrt(max(0., 1. - u * u));
  float curve = apex * arch * (1. + .045 * sin(time + u * 3.));
  float width = .005 + .007 * arch + fwidth(height) * .7;
  float strand = exp(-abs(height - curve) / width);
  return strand * (1. - smoothstep(.86, 1., abs(u))) * smoothstep(.004, .025, height);
}
void main() {
  vec2 p = vSolarQuad * uExtent;
  float r = length(p);
  if (r < .975 || r > uExtent) discard;
  float angle = atan(p.y, p.x), t = uTime * .018;
  float h = max(0., r - 1.);
  float field = angle + .13 * sin(angle * 3. - t * .23) + h * .12 * sin(angle * 2. + .4);
  float strands = .5 + .23 * sin(field * 13. + sin(field * 5. + t * .31))
                       + .16 * sin(field * 29. - t * .19 + h * 3.)
                       + .08 * sin(field * 61. + t * .27);
  float equator = .35 + .65 * pow(abs(cos(angle + .32)), 3.);
  float extent = .15 + .30 * equator + .12 * pow(max(0., strands), 2.);
  float envelope = 1. - smoothstep(uExtent * .81, uExtent, r);
  float inner = exp(-h * 21.) * .64 + exp(-h * 8.2) * .17;
  float rays = pow(max(0., strands), 3.) * exp(-h / extent) * .31 * equator;
  float arcs = solarArc(angle, h, -.52, .13, .17, t)
             + .63 * solarArc(angle, h, -.53, .19, .24, t + .7)
             + .75 * solarArc(angle, h, 2.18, .10, .13, t + 2.);
  float alpha = mix(inner * (.82 + .18 * strands) + arcs * .31, rays, uLayer);
  alpha *= smoothstep(.978, 1.014, r) * envelope * uOpacity;
  vec3 color = mix(vec3(1.10, .57, .22), vec3(.65, .64, .57), smoothstep(.07, .7, h));
  color = mix(color, vec3(.91, .24, .075), clamp(arcs * (1. - uLayer) * .6, 0., 1.));
  gl_FragColor = vec4(color, alpha);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const HALO_VERTEX = `
varying vec3 vSolarNormal, vSolarView, vSolarLocalNormal;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.);
  vSolarNormal = normalMatrix * normal;
  vSolarLocalNormal = normal;
  vSolarView = -mv.xyz;
  gl_Position = projectionMatrix * mv;
}`;

const HALO_FRAGMENT = `
uniform vec3 uSunDirection;
uniform float uOpacity;
varying vec3 vSolarNormal, vSolarView, vSolarLocalNormal;
void main() {
  float mu = max(0., dot(normalize(vSolarNormal), normalize(vSolarView)));
  float rim = pow(1. - mu, 3.8);
  float day = smoothstep(-.18, .6, dot(normalize(vSolarLocalNormal), uSunDirection));
  gl_FragColor = vec4(vec3(.12, .37, .79), rim * (.025 + .56 * day) * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const BELT_VERTEX = `
attribute vec3 aRockColor;
attribute float aSize, aSpeed;
uniform float uTime, uDpr, uSize;
varying vec3 vRockColor, vRockSun;
void main() {
  float angle = uTime * aSpeed, c = cos(angle), s = sin(angle);
  vec3 p = vec3(c * position.x - s * position.y, s * position.x + c * position.y, position.z);
  vec4 mv = modelViewMatrix * vec4(p, 1.);
  vec3 sun = (modelViewMatrix * vec4(0., 0., 0., 1.)).xyz;
  vRockSun = normalize(sun - mv.xyz);
  vRockColor = aRockColor;
  gl_Position = projectionMatrix * mv;
  gl_PointSize = clamp(aSize * uDpr * uSize * clamp(12. / max(.1, -mv.z), .65, 1.65),
                       .5 * uDpr, 1.65 * uDpr);
}`;

const BELT_FRAGMENT = `
uniform float uOpacity;
varying vec3 vRockColor, vRockSun;
void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  float r2 = dot(p, p);
  if (r2 > 1.) discard;
  vec3 normal = normalize(vec3(p.x, -p.y, sqrt(max(0., 1. - r2))));
  float day = .14 + .86 * max(0., dot(normal, normalize(vRockSun)));
  float edge = 1. - smoothstep(.48, 1., r2);
  gl_FragColor = vec4(vRockColor * day, edge * uOpacity);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

// These albedo variations feed MeshStandardMaterial, retaining real point-light
// shading and dark nightsides instead of baking light into a planet texture.
const SURFACE_DETAIL = {
  venus: `
    vec3 p = normalize(vSolarSurface);
    float cloud = solarNoise(p * 7.4);
    float ribbons = sin(p.y * 28. + cloud * 5.);
    vec3 ochre = mix(vec3(.62, .49, .31), vec3(.95, .88, .69), .35 + cloud * .65);
    diffuseColor.rgb *= ochre * (.94 + ribbons * .055);`,
  mars: `
    vec3 p = normalize(vSolarSurface);
    float terrain = solarNoise(p * 5.3), grit = solarNoise(p * 27.);
    vec3 rust = mix(vec3(.35, .115, .048), vec3(.77, .36, .145), smoothstep(.2, .77, terrain));
    rust *= .9 + .17 * grit;
    rust = mix(rust, vec3(.76, .68, .52), smoothstep(.87, .975, abs(p.y)) * .72);
    diffuseColor.rgb *= rust;`,
  jupiter: `
    vec3 p = normalize(vSolarSurface);
    float flow = solarNoise(p * 13.);
    float belts = sin(p.y * 36. + (flow - .5) * 2.5);
    vec3 gas = mix(vec3(.88, .77, .59), vec3(.43, .255, .135), smoothstep(-.28, .62, belts));
    gas += .036 * sin(p.y * 137. + flow * 7.) * (1. - smoothstep(.9, 2.8, fwidth(p.y) * 137.));
    gas = mix(gas, vec3(.39, .33, .25), smoothstep(.52, .95, abs(p.y)) * .52);
    float longitude = atan(p.z, p.x) - .48;
    float stormLat = (p.y + .24) / .072, stormLon = sin(longitude) / .23;
    float storm = exp(-stormLat * stormLat - stormLon * stormLon);
    storm *= smoothstep(0., .6, cos(longitude));
    gas = mix(gas, vec3(.63, .25, .10), storm * .87);
    diffuseColor.rgb *= gas;`,
  saturn: `
    vec3 p = normalize(vSolarSurface);
    float cloud = solarNoise(p * 9.);
    float bands = sin(p.y * 48. + cloud * .9);
    diffuseColor.rgb *= vec3(.96, .90, .78) * (.96 + .055 * bands);`,
  uranus: `
    vec3 p = normalize(vSolarSurface);
    float haze = solarNoise(p * 5.);
    float bands = sin(p.y * 21. + haze * .7);
    diffuseColor.rgb *= mix(vec3(.30, .58, .63), vec3(.47, .72, .71), haze) * (.98 + .02 * bands);`,
  neptune: `
    vec3 p = normalize(vSolarSurface);
    float cloud = solarNoise(p * 9.);
    float bands = sin(p.y * 28. + cloud * 1.4);
    diffuseColor.rgb *= mix(vec3(.055, .17, .43), vec3(.12, .32, .66), cloud) * (.97 + .055 * bands);`
};

// The same filtered optical profile drives the visible ring and its globe shadow.
const SOLAR_RING_PROFILE = `
float solarRingProfile(float u) {
  float footprint = max(fwidth(u), .0005);
  float cassini = (1. - smoothstep(.014, .024 + footprint * .5, abs(u - .689))) * min(1., .038 / footprint);
  float encke = (1. - smoothstep(.0015, .0035 + footprint * .5, abs(u - .942))) * min(1., .005 / footprint);
  float bands = .95 + .045 * sin(u * 231.) * (1. - smoothstep(.8, 2.8, footprint * 231.));
  return smoothstep(0., .014, u) * (1. - smoothstep(.982, 1., u))
       * (1. - cassini * .97) * (1. - encke * .65) * bands;
}`;

const clamp = (n, low = 0, high = 1) => Math.max(low, Math.min(high, n));
const reveal = (a, start, end) => {
  const t = clamp((a - start) / (end - start));
  return t * t * (3 - 2 * t);
};

export function buildSolarSystem({ THREE, ASTRO, mobile, model, maps, sphere, standard, basic, ownGeometry, ownMaterial, part, orbitLine, atmosphere, pointCloud, randomFrom, TAU }) {
  const root = model.root;
  const fadeMaterials = [], orbitFades = [], spins = [], lightDirections = [];
  const zero = [0, 0, 0];
  function assembled(node, options = {}) {
    return part(model, node, { ...options, scatter: zero, turn: zero, inspect: zero, inspectTurn: zero });
  }
  function litMaterial(options, style) {
    const material = standard({ metalness: 0, roughness: 1, ...options, transparent: true, opacity: 0 });
    fadeMaterials.push({ material, opacity: 1 });
    material.onBeforeCompile = shader => {
      shader.vertexShader = `varying vec3 vSolarSurface;\n${shader.vertexShader}`
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSolarSurface = position;');
      shader.fragmentShader = `varying vec3 vSolarSurface;\n${SOLAR_NOISE}\n${shader.fragmentShader}`
        .replace('#include <map_fragment>', `#include <map_fragment>\n${SURFACE_DETAIL[style] || ''}`);
      if (style === 'earth') {
        // Infer water only from the local albedo; land keeps its broad matte lobe.
        shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          float solarOcean = smoothstep(.018, .115, diffuseColor.b - max(diffuseColor.r, diffuseColor.g * .92));
          roughnessFactor = mix(.95, .34, solarOcean);`);
      }
    };
    material.customProgramCacheKey = () => `observatory-solar-albedo-v2-${style}`;
    return material;
  }

  const sunGroup = new THREE.Group(); sunGroup.name = 'solar-sun'; root.add(sunGroup);
  assembled(sunGroup, { delay: .025, kind: 'sun' });
  const sunRadius = .78;
  const sunMaterial = ownMaterial(new THREE.ShaderMaterial({
    defines: mobile ? { SOLAR_MOBILE: 1 } : {},
    uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: SUN_VERTEX, fragmentShader: SUN_FRAGMENT,
    transparent: true, depthWrite: true
  }));
  const sun = new THREE.Mesh(sphere('large'), sunMaterial);
  sun.name = 'solar-photosphere'; sun.scale.setScalar(sunRadius); sun.visible = false; sunGroup.add(sun);

  const quad = ownGeometry(new THREE.BufferGeometry());
  quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  quad.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  quad.setIndex([0, 1, 2, 0, 2, 3]); quad.computeBoundingSphere();
  const coronas = [1.62, 2.08].map((extent, layer) => {
    const material = ownMaterial(new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 0 }, uExtent: { value: extent }, uLayer: { value: layer } },
      vertexShader: CORONA_VERTEX, fragmentShader: CORONA_FRAGMENT,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
    }));
    const node = new THREE.Mesh(quad, material);
    node.name = layer ? 'solar-coronal-streamers' : 'solar-inner-corona';
    node.scale.setScalar(sunRadius * extent); node.renderOrder = 2; node.frustumCulled = false;
    node.visible = false; sunGroup.add(node); return node;
  });

  // The host converts this model-space intensity to world-space intensity each
  // frame: sunIntensity * (stage.scale.x * root.scale.x) ** 2. No finite cutoff.
  const light = new ASTRO.PointLight('#fff1dc', 26, 0, 2);
  light.name = 'solar-key-light'; light.visible = false; root.add(light);
  model.sunLight = light; model.sunIntensity = 26;

  // name, id, orbit radius, visual radius, phase, orbit speed, spin, axial tilt,
  // oblateness. At most .024 rad separates the individual orbital planes.
  const settings = [
    ['水星', 'mercury', 1.12, .039, 2.62, .112, .023, .001, 1],
    ['金星', 'venus',   1.47, .064, 5.55, .073, -.012, .046, 1],
    ['地球', 'earth',   1.82, .072, .91,  .052, .115, .409, 1],
    ['火星', 'mars',    2.20, .053, 3.77, .039, .104, .439, 1],
    ['木星', 'jupiter', 2.87, .215, .29,  .022, .185, .054, .936],
    ['土星', 'saturn',  3.55, .175, 3.36, .014, .165, .466, .916],
    ['天王星', 'uranus',4.18, .109, 1.98, .0093, -.091, 1.706, .977],
    ['海王星', 'neptune',4.78,.104, 5.89, .0064, .101, .494, .983]
  ];
  const planetProbes = [];
  settings.forEach(([name, id, orbitRadius, radius, phase, speed, spin, tilt, squash], index) => {
    const plane = new THREE.Group(); plane.name = `solar-${id}-plane`;
    plane.rotation.set((index % 3 - 1) * .009, (index % 2 ? 1 : -1) * .006, 0); root.add(plane);
    const orbit = orbitLine(plane, orbitRadius, orbitRadius, {
      focus: 0, opacity: 0, color: index < 4 ? '#9c9180' : '#8294a4', width: mobile ? .0053 : .0042
    });
    orbit.name = `solar-${id}-orbit`;
    assembled(orbit, { delay: .08 + index * .025, kind: 'orbit' });
    orbitFades.push({ material: orbit.material, opacity: index < 4 ? .24 : .29, delay: .08 + index * .025 });

    const carrier = new THREE.Group(); carrier.name = `solar-${id}-carrier`; plane.add(carrier);
    const axial = new THREE.Group(); axial.rotation.set(Math.PI / 2 - tilt, 0, id === 'saturn' ? -.12 : .07);
    carrier.add(axial);
    const options = { color: '#ffffff' };
    if (id === 'mercury') { options.map = maps.moon; options.color = '#aaa69e'; }
    if (id === 'earth') { options.map = maps.earth; options.roughness = .93; }
    if (id === 'mars') { options.map = maps.moon; }
    if ((id === 'mercury' || id === 'mars') && maps.moonBump) {
      options.bumpMap = maps.moonBump; options.bumpScale = radius * .018;
    }
    if (id === 'venus') options.roughness = .96;
    if (id === 'saturn') { options.map = maps.saturn; options.color = '#f1e4cd'; }
    const material = litMaterial(options, id);
    const planet = new THREE.Mesh(sphere('small'), material);
    planet.name = `solar-${id}`; planet.scale.set(radius, radius * squash, radius);
    planet.userData.solarRadius = radius; axial.add(planet);
    spins.push({ node: planet, speed: spin, phase: index * .67 });
    planetProbes.push({ name, node: planet });

    if (id === 'earth') {
      const cloudsMaterial = standard({
        map: maps.clouds, alphaMap: maps.clouds, color: '#ffffff', roughness: 1,
        transparent: true, opacity: 0, depthWrite: false
      });
      fadeMaterials.push({ material: cloudsMaterial, opacity: .61 });
      const clouds = new THREE.Mesh(sphere('small'), cloudsMaterial);
      clouds.name = 'solar-earth-clouds'; clouds.scale.setScalar(radius * 1.018); axial.add(clouds);
      spins.push({ node: clouds, speed: spin * 1.035, phase: .22 + index * .67 });
      const direction = new THREE.Vector3(1, 0, 0);
      const haloMaterial = ownMaterial(new THREE.ShaderMaterial({
        uniforms: { uSunDirection: { value: direction }, uOpacity: { value: 0 } },
        vertexShader: HALO_VERTEX, fragmentShader: HALO_FRAGMENT,
        transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
      }));
      const halo = new THREE.Mesh(sphere('small'), haloMaterial);
      halo.name = 'solar-earth-atmosphere'; halo.scale.setScalar(radius * 1.068); axial.add(halo);
      lightDirections.push({ carrier, direction, inverse: axial.quaternion.clone().invert(), halo });
    }

    if (id === 'saturn') {
      const inner = 1.24, outer = 2.22;
      const geometry = ownGeometry(new ASTRO.RingGeometry(inner, outer, mobile ? 128 : 192, mobile ? 10 : 16));
      const positions = geometry.getAttribute('position'), uv = geometry.getAttribute('uv');
      for (let i = 0; i < positions.count; i++) {
        const r = Math.hypot(positions.getX(i), positions.getY(i));
        uv.setXY(i, clamp((r - inner) / (outer - inner)), .5);
      }
      uv.needsUpdate = true; geometry.computeBoundingSphere();
      const direction = new THREE.Vector3(1, 0, 0);
      const bodyDirection = new THREE.Vector3(1, 0, 0);
      const ringMaterial = standard({
        map: maps.ring, color: '#e6d7bc', roughness: 1, metalness: 0,
        side: THREE.DoubleSide, transparent: true, opacity: 0, alphaTest: .018, depthWrite: false
      });
      ringMaterial.forceSinglePass = true;
      fadeMaterials.push({ material: ringMaterial, opacity: .88 });
      const ringTime = { value: 0 };
      ringMaterial.onBeforeCompile = shader => {
        shader.uniforms.uSolarRingSun = { value: direction };
        shader.uniforms.uSolarRingTime = ringTime;
        shader.vertexShader = `uniform vec3 uSolarRingSun;\nvarying vec3 vSolarRingPosition, vSolarRingLight;\n${shader.vertexShader}`
          .replace('#include <begin_vertex>', `#include <begin_vertex>
            vSolarRingPosition = position;
            vSolarRingLight = normalize((modelViewMatrix * vec4(uSolarRingSun, 0.)).xyz);`);
        shader.fragmentShader = `uniform vec3 uSolarRingSun;\nuniform float uSolarRingTime;\nvarying vec3 vSolarRingPosition, vSolarRingLight;\n${SOLAR_RING_PROFILE}\n${shader.fragmentShader}`
          .replace('#include <map_fragment>', `#include <map_fragment>
            float solarRadius = length(vSolarRingPosition.xy);
            float solarU = clamp((solarRadius - 1.24) / .98, 0., 1.);
            float solarAdvection = atan(vSolarRingPosition.y, vSolarRingPosition.x) + uSolarRingTime * .12 / pow(solarRadius, 1.5);
            float solarWake = sin(solarU * 127. + 2. * sin(solarAdvection * 7.)) * .025;
            solarWake *= 1. - smoothstep(.8, 2.8, fwidth(solarU) * 127.);
            diffuseColor.a *= solarRingProfile(solarU);
            diffuseColor.rgb *= .95 + solarWake;`)
          .replace('#include <opaque_fragment>', `
            // Transform the light ray into the oblate globe's metric, not a sphere.
            vec3 solarRayP = vSolarRingPosition * vec3(1., 1., 1. / .916);
            vec3 solarRayD = normalize(uSolarRingSun * vec3(1., 1., 1. / .916));
            float solarAlong = dot(solarRayP, solarRayD);
            float solarImpact = length(solarRayP - solarRayD * solarAlong);
            float solarPenumbra = .012 + max(0., -solarAlong) * .006 + fwidth(solarImpact);
            float solarShadow = (1. - smoothstep(1. - solarPenumbra, 1. + solarPenumbra, solarImpact))
                              * (1. - smoothstep(-.035, .02, solarAlong));
            float solarPhase = dot(normalize(vViewPosition), normalize(vSolarRingLight));
            float solarForward = pow(max(0., -solarPhase), 6.);
            outgoingLight = (outgoingLight + diffuseColor.rgb * (.012 + .045 * solarForward)) * (1. - solarShadow * .89);
            #include <opaque_fragment>`);
      };
      ringMaterial.customProgramCacheKey = () => 'observatory-solar-ice-ring-v2';
      const ring = new THREE.Mesh(geometry, ringMaterial);
      ring.name = 'solar-saturn-rings'; ring.rotation.x = Math.PI / 2; ring.scale.setScalar(radius); axial.add(ring);
      lightDirections.push({ carrier, direction, inverse: axial.quaternion.clone().multiply(ring.quaternion).invert(), ringTime });
      lightDirections.push({ carrier, direction: bodyDirection, inverse: axial.quaternion.clone().invert(), spin: planet });
      // Analytic ring shadow on the oblate globe, using the same radial strip.
      const coat = material.onBeforeCompile;
      material.onBeforeCompile = shader => {
        coat(shader);
        shader.uniforms.uSolarBodySun = { value: bodyDirection };
        shader.uniforms.uSolarRingMap = { value: maps.ring };
        shader.fragmentShader = `uniform vec3 uSolarBodySun;\nuniform sampler2D uSolarRingMap;\n${SOLAR_RING_PROFILE}\n${shader.fragmentShader}`
          .replace('#include <opaque_fragment>', `
            vec3 solarP = normalize(vSolarSurface) * vec3(1., .916, 1.);
            float solarSafeY = (uSolarBodySun.y < 0. ? -1. : 1.) * max(.006, abs(uSolarBodySun.y));
            float solarRayT = -solarP.y / solarSafeY;
            vec3 solarHit = solarP + uSolarBodySun * solarRayT;
            float solarRingU = (length(solarHit.xz) - 1.24) / .98;
            float solarRingAlpha = texture2D(uSolarRingMap, vec2(clamp(solarRingU, 0., 1.), .5)).a;
            float solarOcclusion = solarRingProfile(solarRingU) * solarRingAlpha * step(.001, solarRayT)
                                 * smoothstep(.006, .028, abs(uSolarBodySun.y));
            outgoingLight *= 1. - solarOcclusion * .64;
            #include <opaque_fragment>`);
      };
      material.customProgramCacheKey = () => 'observatory-solar-saturn-ring-shadow-v2';
    }

    const record = assembled(carrier, {
      delay: .10 + index * .027, kind: 'planet',
      motion(time, entry) {
        const angle = phase + time * speed;
        entry.basePosition.set(Math.cos(angle) * orbitRadius, Math.sin(angle) * orbitRadius, 0);
      }
    });
    record.motion(0, record); carrier.position.copy(record.basePosition);
  });

  // Real, thin rocky debris in XY: individual Kepler-like angular speeds are
  // evaluated by the vertex shader, with no unrelated global cloud rotation.
  const count = mobile ? 1500 : 4200, random = randomFrom(73129);
  const positions = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count), speeds = new Float32Array(count);
  const rockColors = ['#a39a86', '#82796b', '#b4aa97', '#6f6c65'].map(color => new THREE.Color(color));
  for (let i = 0; i < count; i++) {
    const angle = random() * TAU;
    let radius = 2.42 + (random() + random()) * .112;
    // A narrow density depression suggests the main belt's resonant structure.
    if (radius > 2.535 && radius < 2.553) radius += random() < .5 ? -.022 : .022;
    positions.set([Math.cos(angle) * radius, Math.sin(angle) * radius, (random() + random() - 1) * .022], i * 3);
    const color = rockColors[i % rockColors.length], shade = .69 + random() * .3;
    colors.set([color.r * shade, color.g * shade, color.b * shade], i * 3);
    sizes[i] = .57 + random() ** 2 * .94;
    speeds[i] = .027 * (2.54 / radius) ** 1.5;
  }
  const beltGeometry = ownGeometry(new THREE.BufferGeometry());
  beltGeometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  beltGeometry.setAttribute('aRockColor', new THREE.BufferAttribute(colors, 3));
  beltGeometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
  beltGeometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
  beltGeometry.computeBoundingSphere();
  const beltMaterial = ownMaterial(new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uDpr: { value: 1 }, uSize: { value: 1 }, uOpacity: { value: 0 } },
    vertexShader: BELT_VERTEX, fragmentShader: BELT_FRAGMENT,
    transparent: true, depthWrite: false, blending: THREE.NormalBlending
  }));
  const asteroidBelt = new THREE.Points(beltGeometry, beltMaterial);
  asteroidBelt.name = 'solar-asteroid-belt'; root.add(asteroidBelt);
  assembled(asteroidBelt, { delay: .23, kind: 'belt' });

  model.solar = { sun, planets: planetProbes, asteroidBelt, extent: 4.9 };
  model.updateSolar = (time = 0, assembly = 0, pixelRatio = 1, anchorWidth = 1000) => {
    const a = clamp(assembly), bodyAlpha = reveal(a, .17, .86), sunAlpha = reveal(a, .16, .83);
    sunMaterial.uniforms.uTime.value = time; sunMaterial.uniforms.uOpacity.value = sunAlpha;
    sun.visible = sunAlpha > .001; sun.rotation.y = time * .017; sun.rotation.z = .11;
    light.visible = sunAlpha > .001;
    for (let i = 0; i < coronas.length; i++) {
      const corona = coronas[i], alpha = reveal(a, .30 + i * .07, .94);
      corona.material.uniforms.uTime.value = time; corona.material.uniforms.uOpacity.value = alpha;
      corona.visible = alpha > .001;
    }
    for (const item of fadeMaterials) item.material.opacity = item.opacity * bodyAlpha;
    for (const item of orbitFades) item.material.opacity = item.opacity * reveal(a, .20 + item.delay * .45, .94);
    for (const item of spins) item.node.rotation.y = item.phase + time * item.speed;
    for (const item of lightDirections) {
      item.direction.copy(item.carrier.position).negate().normalize().applyQuaternion(item.inverse);
      // The globe rotates under fixed rings; its shader receives body-local sun.
      if (item.spin) item.direction.applyAxisAngle(item.spin.up, -item.spin.rotation.y);
      if (item.ringTime) item.ringTime.value = time;
      if (item.halo) {
        item.halo.material.uniforms.uOpacity.value = reveal(a, .4, .94);
        item.halo.visible = a > .4;
      }
    }
    beltMaterial.uniforms.uTime.value = time;
    beltMaterial.uniforms.uDpr.value = clamp(pixelRatio, 1, 2.5);
    beltMaterial.uniforms.uSize.value = clamp(Math.sqrt(Math.max(1, anchorWidth) / 1000), .62, 1.12);
    beltMaterial.uniforms.uOpacity.value = .79 * reveal(a, .38, .94);
    asteroidBelt.visible = a > .38;
  };
  // A newly created forming model must not expose opaque globes or halos before
  // the host's first update. Visibility of inactive roots remains host-owned.
  model.updateSolar(0, 0, 1, mobile ? 390 : 1000);
  return model;
}
