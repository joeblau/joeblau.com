uniform sampler2D paper;
uniform sampler2D edge;
uniform sampler2D fire;
uniform float time;
uniform vec2 viewport;
varying vec2 vUv;

float hash(vec2 p) {
  vec3 q = fract(p.xyx * vec3(.1031, .1030, .0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 cell = floor(p);
  vec2 f = fract(p);
  f = f * f * (3. - 2. * f);
  return mix(mix(hash(cell), hash(cell + vec2(1, 0)), f.x),
             mix(hash(cell + vec2(0, 1)), hash(cell + 1.), f.x), f.y);
}

void main() {
  float aspect = viewport.x / viewport.y;
  float wide = smoothstep(.55, 1.55, aspect);
  vec2 sheetUV = aspect < 1. ? vUv : vec2(vUv.y, 1. - vUv.x);
  sheetUV = (sheetUV - .5) * min(vec2(min(aspect, 1./aspect) * 1.78,
                                      max(aspect, 1./aspect) / 1.78), 1.) + .5;
  vec3 sheet = texture2D(paper, sheetUV).rgb;
  sheet *= vec3(.96, .87, .81);

  // In each burning corner, project the icon's scorched edge along a diagonal.
  // Keep the lower edge clear of the wordmark and navigation.
  bool lower = vUv.x + vUv.y < 1.;
  vec2 extent = lower ? mix(vec2(.245, .36), vec2(.325, .51), wide)
                      : mix(vec2(.25, .30), vec2(.30, .51), wide);
  if (viewport.y <= 540. && aspect >= 1.25) extent *= .68;
  vec2 p = (lower ? vUv : 1. - vUv) / extent;
  // Bend the burning edges away from the title and links in portrait.
  p = pow(p, vec2(mix(.40, 1., smoothstep(.72, 1.55, aspect))));
  float depth = p.x + p.y - 1.;
  float grain = hash(gl_FragCoord.xy) - .5;
  vec3 color = sheet;

  if (depth < .65) {
    float along = .5 + .5 * (p.x - p.y);
    float x = lower ? .04 + .92 * along : .72 - .71 * along;
    vec2 pos = vUv * viewport / min(viewport.x, viewport.y);
    float fibre = noise(pos * 355.);
    float roughness = .118 * (noise(pos * 10.) - .5)
                    + .052 * (noise(pos * 39.) - .5)
                    + .022 * (noise(pos * 106.) - .5)
                    + .009 * (fibre - .5);
    float y = .60 + .2 * (x - .5) + .81 * depth + roughness;
    vec4 rim = texture2D(edge, vec2(x, 1. - y));

    // The exposed fibres catch at different rates. Keep the paper itself still.
    float heat = noise(vec2(x * 9., time * .74));
    float coal = noise(vec2(x * 39. + time * .6, y * 28. - time * 1.5));
    float pulse = .58 + heat * .79 + (coal - .5) * .65;
    vec3 hot = rim.rgb * vec3(1.04, .89, .74) * pulse;
    hot += vec3(.26, .15, .045) * pow(rim.r, 4.) * coal;

    // Smoke and thin ribbons of flame in the gaps beyond the charred lip.
    vec2 flow = pos * 5. - vec2(.11, .24) * time;
    float curl = noise(flow + noise(flow * 1.8)) - .5;
    float eddy = noise(flow * 3. + curl * 2.) - .5;
    vec2 flameUV = vec2(x * 1.7 + curl * .26 + eddy * .06, y + curl * .32);
    vec3 flame = texture2D(fire, flameUV).rgb;
    float glow = exp(-abs(depth) * 4.) * (.4 + heat);
    vec3 ash = vec3(.023, .012, .010) + vec3(.19, .040, .012) * glow;
    ash += flame * vec3(.52, .36, .18) * glow * (.77 + curl + eddy * .6);
    color = mix(ash, hot, rim.a);
    color = mix(color, sheet, smoothstep(.15, .52, depth));
    color += vec3(.105, .024, .004) * glow * (1. - smoothstep(.18, .65, depth));
  }

  gl_FragColor = vec4(color + grain * .021, 1.);
}
