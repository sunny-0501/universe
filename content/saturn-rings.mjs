// Original project rendering: a continuous optically dense ring plus orbiting ice/rock grains.
// The radial density/color profile is the credited local Solar System Scope ring texture.
const RING_FIELD = `
float ringHash(vec2 p) {
  p = fract(p * vec2(.1031, .11369));
  p += dot(p, p.yx + 19.19);
  return fract((p.x + p.y) * p.x);
}
float ringNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(ringHash(i), ringHash(i + vec2(1., 0.)), f.x),
             mix(ringHash(i + vec2(0., 1.)), ringHash(i + vec2(1., 1.)), f.x), f.y);
}
float ringWave(float radius, float frequency, float phase) {
  float resolved = 1. - smoothstep(.8, 2.8, fwidth(radius) * frequency);
  return sin(radius * frequency + phase) * resolved;
}
float ringDivision(float radius) {
  // Preserve the main division used by the host's projected globe shadow.
  float cassini = smoothstep(1.772, 1.781, radius) * (1. - smoothstep(1.805, 1.815, radius));
  float footprint = max(fwidth(radius), .0002);
  float encke = (1. - smoothstep(.0012, .0032 + footprint * .5, abs(radius - 2.031))) * min(1., .0044 / footprint);
  float keeler = (1. - smoothstep(.0005, .0015 + footprint * .5, abs(radius - 2.072))) * min(1., .002 / footprint);
  return (1. - cassini) * (1. - encke * .72) * (1. - keeler * .48);
}`;

const RING_SHADOW = `
float ringGlobeShadow(vec3 p, vec3 direction) {
  float along = dot(p, direction);
  float impact = length(p - direction * along);
  float penumbra = .009 + max(0., -along) * .004;
  return (1. - smoothstep(1. - penumbra, 1. + penumbra, impact))
       * (1. - smoothstep(-.025, .015, along));
}`;

export function buildSaturnRings({THREE,ASTRO,mobile,model,maps,ownGeometry,ownMaterial,standard,part,inverse,sun}) {
  const inner = 1.13, outer = 2.09, tau = Math.PI * 2;
  const group = new THREE.Group(); model.root.add(group);
  const profileCanvas = document.createElement('canvas');
  profileCanvas.width = maps.ring.image.width; profileCanvas.height = 1;
  const context = profileCanvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(maps.ring.image, 0, 0, profileCanvas.width, 1);
  const profile = context.getImageData(0, 0, profileCanvas.width, 1).data;
  const sample = r => {
    const u = (r - inner) / (outer - inner);
    const i = Math.min(profileCanvas.width - 1, Math.max(0, Math.floor(u * (profileCanvas.width - 1)))) * 4;
    return { rgb: [profile[i], profile[i + 1], profile[i + 2]], density: profile[i + 3] / 255 };
  };
  const opacity = { value: 1 }, ringTime = { value: 0 };
  const geometry = ownGeometry(new ASTRO.RingGeometry(inner, outer, mobile ? 384 : 768, mobile ? 12 : 24));
  const positions = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < positions.count; i++) {
    uv.setXY(i, (Math.hypot(positions.getX(i), positions.getY(i)) - inner) / (outer - inner), .5);
  }
  uv.needsUpdate = true; geometry.rotateX(-Math.PI / 2); geometry.computeBoundingSphere();
  const surface = standard({
    map: maps.ring, color: '#e8ddc9', transparent: true, opacity: .72, alphaTest: .006,
    side: THREE.DoubleSide, depthWrite: false, roughness: .96, metalness: 0
  });
  surface.defines = { ...surface.defines, ...(mobile ? { RING_MOBILE: 1 } : {}) };
  surface.forceSinglePass = true;
  surface.onBeforeCompile = shader => {
    shader.uniforms.uGlobeInverse = { value: inverse };
    shader.uniforms.uSunDirection = { value: sun };
    shader.uniforms.uRingAssembly = opacity;
    shader.uniforms.uRingTime = ringTime;
    shader.vertexShader = `
      varying vec3 vRingWorld, vRingLocal, vRingNormalView, vRingSunView;
      uniform vec3 uSunDirection;
      ${shader.vertexShader}`.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vRingWorld = (modelMatrix * vec4(transformed, 1.)).xyz;
        vRingLocal = transformed;
        vRingNormalView = normalMatrix * normal;
        vRingSunView = (viewMatrix * vec4(uSunDirection, 0.)).xyz;`);
    shader.fragmentShader = `
      varying vec3 vRingWorld, vRingLocal, vRingNormalView, vRingSunView;
      uniform mat4 uGlobeInverse;
      uniform vec3 uSunDirection;
      uniform float uRingAssembly, uRingTime;
      ${RING_FIELD}
      ${RING_SHADOW}
      ${shader.fragmentShader}`
      .replace('#include <map_fragment>', `#include <map_fragment>
        float ringRadius = length(vRingLocal.xz);
        // Sample the inverse orbit: the disk texture travels with the ice grains.
        float ringAngle = uRingTime * .12 / pow(ringRadius, 1.5);
        vec2 ringFlow = mat2(cos(ringAngle), sin(ringAngle), -sin(ringAngle), cos(ringAngle)) * vRingLocal.xz;
        float ringFootprint = length(fwidth(ringFlow));
        float ringGrain = .5 + (ringNoise(ringFlow * 137.) - .5) * (1. - smoothstep(.55, 2.4, ringFootprint * 137.));
        float ringFine = 0.;
        #ifndef RING_MOBILE
          ringFine = (ringNoise(ringFlow * 391.) - .5)
                   * (1. - smoothstep(.0015, .007, ringFootprint));
        #endif
        float ringBands = .94 + .045 * ringWave(ringRadius, 213., sin(ringRadius * 41.) * .6)
                              + .026 * ringWave(ringRadius, 761., 1.4)
                              + .014 * ringWave(ringRadius, 1703., ringGrain * .7);
        float ringEdges = smoothstep(1.13, 1.142, ringRadius) * (1. - smoothstep(2.081, 2.09, ringRadius));
        float ringC = 1. - smoothstep(1.36, 1.48, ringRadius);
        vec3 ringIce = mix(vec3(1.03, 1.015, .98), vec3(.84, .80, .74), ringC * .52);
        // The ring bed carries visible ice-sand relief instead of a smooth fill.
        diffuseColor.rgb *= ringIce * ringBands * (.58 + .78 * ringGrain + .16 * ringFine);
        float ringDensity = clamp(diffuseColor.a * ringDivision(ringRadius) * ringEdges * ringBands
          * (.76 + .48 * ringGrain), 0., .97);
        float ringMuView = max(.22, abs(dot(normalize(vRingNormalView), normalize(vViewPosition))));
        // A longer path through the thin layer increases optical depth at grazing views.
        diffuseColor.a = (1. - pow(max(.03, 1. - ringDensity), .65 / ringMuView)) * uRingAssembly;`)
      .replace('#include <opaque_fragment>', `
        vec3 ringP = (uGlobeInverse * vec4(vRingWorld, 1.)).xyz;
        vec3 ringD = normalize((uGlobeInverse * vec4(uSunDirection, 0.)).xyz);
        float ringShadow = ringGlobeShadow(ringP, ringD);
        float ringPhase = dot(normalize(vViewPosition), normalize(vRingSunView));
        float ringForward = pow(max(0., -ringPhase), 6.);
        float ringBack = pow(max(0., ringPhase), 12.);
        float ringMuSun = abs(dot(normalize(vRingNormalView), normalize(vRingSunView)));
        // Restrained transmission and opposition brightening; the shadow affects both faces.
        outgoingLight *= .89 + .07 * ringBack;
        outgoingLight += diffuseColor.rgb * (.018 + .065 * ringForward) * (.35 + .65 * ringMuSun);
        outgoingLight *= 1. - ringShadow * .90;
        #include <opaque_fragment>`);
  };
  surface.customProgramCacheKey = () => `saturn-granular-ice-rings-3-${mobile ? 'mobile' : 'desktop'}`;
  const disk = new THREE.Mesh(geometry, surface); group.add(disk);

  // Dense, individually resolved ice grains sit above the softer granular bed.
  const count = mobile ? 36000 : 110000;
  const xyz = new Float32Array(count * 3), colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count), seeds = new Float32Array(count);
  let seed = 754168;
  const random = () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let n = Math.imul(seed ^ seed >>> 15, 1 | seed);
    n = n + Math.imul(n ^ n >>> 7, 61 | n) ^ n;
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
  let largeGrains = 0;
  const color = new THREE.Color();
  for (let i = 0; i < count; i++) {
    let r, sampled;
    do {
      r = Math.sqrt(inner * inner + random() * (outer * outer - inner * inner));
      sampled = sample(r);
    } while ((r > 1.775 && r < 1.812) || Math.abs(r - 2.031) < .0022
      || Math.abs(r - 2.072) < .0008 || random() > Math.max(.025, sampled.density));
    const angle = random() * tau;
    const thickness = (random() + random() - 1) * (.0014 + .001 * (1 - sampled.density));
    xyz.set([Math.cos(angle) * r, thickness, Math.sin(angle) * r], i * 3);
    const ice = random(), tint = .86 + random() * .48;
    color.setRGB(sampled.rgb[0] / 255, sampled.rgb[1] / 255, sampled.rgb[2] / 255, THREE.SRGBColorSpace).multiplyScalar(tint);
    if (ice > .995) { color.set('#dedbd1'); largeGrains++; }
    colors.set([color.r, color.g, color.b], i * 3);
    sizes[i] = ice > .995 ? 1.25 + random() * 1.0 : .48 + random() ** 2.2 * .92;
    seeds[i] = random();
  }
  const grainsGeometry = ownGeometry(new THREE.BufferGeometry());
  grainsGeometry.setAttribute('position', new THREE.Float32BufferAttribute(xyz, 3));
  grainsGeometry.setAttribute('aColor', new THREE.Float32BufferAttribute(colors, 3));
  grainsGeometry.setAttribute('aSize', new THREE.Float32BufferAttribute(sizes, 1));
  grainsGeometry.setAttribute('aSeed', new THREE.Float32BufferAttribute(seeds, 1));
  grainsGeometry.computeBoundingSphere();
  const grainsMaterial = ownMaterial(new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.NormalBlending,
    uniforms: {
      uTime: { value: 0 }, uDpr: { value: 1 }, uScale: { value: 1 }, uOpacity: opacity,
      uGlobeInverse: { value: inverse }, uSun: { value: sun }
    },
    vertexShader: `
      attribute vec3 aColor;
      attribute float aSize, aSeed;
      uniform float uTime, uDpr, uScale, uOpacity;
      uniform mat4 uGlobeInverse;
      uniform vec3 uSun;
      varying vec3 vColor, vGrainSun, vGrainView;
      varying float vOpacity, vSunlight, vSeed;
      ${RING_SHADOW}
      void main() {
        float radius = length(position.xz), angle = uTime * .12 / pow(radius, 1.5);
        vec3 p = position;
        p.xz = mat2(cos(angle), -sin(angle), sin(angle), cos(angle)) * p.xz;
        vec4 world = modelMatrix * vec4(p, 1.), mv = viewMatrix * world;
        gl_Position = projectionMatrix * mv;
        float projected = aSize * uDpr * uScale * 12. / max(.1, -mv.z);
        gl_PointSize = clamp(projected, 1., 3. * uDpr);
        vec3 rp = (uGlobeInverse * world).xyz;
        vec3 rd = normalize((uGlobeInverse * vec4(uSun, 0.)).xyz);
        vSunlight = 1. - ringGlobeShadow(rp, rd) * .94;
        vColor = aColor;
        // Preserve subpixel coverage instead of turning distant grains into bright specks.
        vOpacity = uOpacity * min(1., projected * projected / (gl_PointSize * gl_PointSize));
        vGrainSun = normalize((viewMatrix * vec4(uSun, 0.)).xyz);
        vGrainView = normalize(-mv.xyz);
        vSeed = aSeed;
      }`,
    fragmentShader: `
      varying vec3 vColor, vGrainSun, vGrainView;
      varying float vOpacity, vSunlight, vSeed;
      void main() {
        vec2 p = gl_PointCoord * 2. - 1.;
        float turn = vSeed * 6.283185307;
        p = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)) * p;
        p *= vec2(mix(.88, 1.20, vSeed), mix(1.12, .90, vSeed));
        float r2 = dot(p, p);
        if (r2 > 1.) discard;
        vec3 normal = normalize(vec3(p.x, -p.y, sqrt(max(.001, 1. - r2))));
        vec3 light = normalize(vGrainSun), view = normalize(vGrainView);
        float diffuse = max(0., dot(normal, light));
        vec3 halfDirection = light + view;
        halfDirection /= max(.001, length(halfDirection));
        float glint = pow(max(0., dot(normal, halfDirection)), 24.) * (.035 + .065 * vSeed);
        float forward = pow(max(0., -dot(light, view)), 7.) * .065;
        vec3 color = vColor * (.075 + vSunlight * (.16 + .98 * diffuse + forward));
        color += vec3(.94, .93, .88) * glint * vSunlight;
        float edge = 1. - smoothstep(.58, 1., r2);
        gl_FragColor = vec4(color, vOpacity * edge * .90);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  }));
  const grains = new THREE.Points(grainsGeometry, grainsMaterial);
  grains.frustumCulled = false; group.add(grains);
  part(model, group, { delay: .13, kind: 'ring-system', scatter: [0, 0, 0], turn: [0, 0, 0], inspect: [0, 0, 0], inspectTurn: [0, 0, 0] });
  model.ring = { group, disk, grains, particleCount: count, largeGrains, innerRadius: inner, outerRadius: outer };
  model.updateRing = (time = 0, assembly = 0, dpr = 1, width = 680) => {
    ringTime.value = time; opacity.value = Math.max(0, Math.min(1, assembly));
    grainsMaterial.uniforms.uTime.value = time;
    grainsMaterial.uniforms.uDpr.value = Math.max(1, Math.min(2.5, dpr));
    grainsMaterial.uniforms.uScale.value = Math.max(.65, Math.min(1.8, width / 680));
  };
  return model.ring;
}
