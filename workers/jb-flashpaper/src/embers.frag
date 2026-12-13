varying vec3 spark;
varying vec2 direction;

void main() {
  vec2 p = gl_PointCoord * 2. - 1.;
  vec2 q = vec2(dot(p, direction), dot(p, vec2(-direction.y, direction.x)));
  q.y *= .23 + .56 * spark.z;
  q.x += q.y * q.y * .95;
  float blur = smoothstep(.87, 1., spark.x);
  float hot = exp(-dot(q, q) * mix(435., 56., blur)) * (1. - blur * .85);
  float haze = exp(-dot(p, p) * 8.);
  vec3 core = mix(vec3(1.9, .37, .04), vec3(2.6, 1.65, .58), spark.z);
  vec3 color = core * hot + vec3(1., .17, .015) * (haze * .25 + exp(-dot(q, q) * 61.) * .39);
  gl_FragColor = vec4(color * spark.y, 1.);
}
