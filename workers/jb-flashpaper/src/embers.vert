uniform float time;
uniform vec2 viewport;
uniform float pixelRatio;

varying vec3 spark;
varying vec2 direction;

void main() {
  // Each point has its own clock. Nearby embers rise faster and catch more light.
  float phase = position.x * 6.283;
  float proximity = pow(position.z, 3.);
  float age = fract(position.y + time * (.038 + .074 * proximity));
  vec2 p = vec2(position.x, age * 1.14 - .07);
  p.x += age * (.24 + .16 * sin(phase * 57.));
  p.x += .035 * sin(time * .65 + phase * 11.) + .014 * sin(phase * 19. + time * 1.6);
  p.x = fract(p.x + .06) * 1.12 - .06;
  p.y += .012 * sin(time * 1.3 + phase * 30.);
  float angle = .38 + .58 * sin(phase * 16. + time * .93);
  direction = vec2(cos(angle), sin(angle));
  float glow = .67 + .25 * sin(time * 4. + phase * 53.) + .12 * sin(time * 8. + phase);
  // Dim sparks crossing the wordmark, including the ends of the word on phones.
  float clear = smoothstep(.12, .38, length((p - .5) * vec2(min(viewport.x / viewport.y, 1.), 1.35)));
  glow *= mix(.1, 1., clear);
  spark = vec3(proximity, (.37 + proximity * .94) * glow, fract(phase * 19.));
  gl_PointSize = (12. + proximity * 48.) * pixelRatio * min(1., viewport.x / 680. + .22);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}
