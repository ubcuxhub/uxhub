// A small WebGL2 water surface laid over one photo.
// Heightfield simulation on the GPU: two half-float buffers ping-pong (height in R, velocity in G),
// each step spreads the wave to the four neighbours and damps it. The render pass refracts the
// photo by the height gradient and adds a very soft highlight on the crests.
// At rest the height is zero everywhere, so the canvas shows the photo exactly as it is.

import type { HeroSky } from "@/features/marketing/event-pages/uxathon-2027/hooks/useHeroSky";
import { HERO_SKY_FADE } from "./images";

const VERT = `#version 300 es
in vec2 p;
out vec2 uv;
void main(){ uv = p * .5 + .5; gl_Position = vec4(p, 0., 1.); }`;

// one simulation step, with up to 4 drops added this step
const STEP = `#version 300 es
precision highp float;
uniform sampler2D s;
uniform vec2 texel;
uniform float damping;
uniform int nDrops;
uniform vec4 drops[4]; // x, y (sim uv), radius (sim uv, along x), strength
uniform float aspect;  // grid width / height, so drops stay round
in vec2 uv;
out vec4 o;
void main(){
  vec4 c = texture(s, uv);
  float avg = (texture(s, uv - vec2(texel.x, 0.)).r + texture(s, uv + vec2(texel.x, 0.)).r
             + texture(s, uv - vec2(0., texel.y)).r + texture(s, uv + vec2(0., texel.y)).r) * .25;
  c.g += (avg - c.r) * 2.;
  c.g *= damping;
  c.r += c.g;
  for (int i = 0; i < 4; i++) {
    if (i >= nDrops) break;
    vec2 d = uv - drops[i].xy; d.y /= aspect;
    float k = max(0., 1. - length(d) / drops[i].z);
    c.r += (.5 - .5 * cos(k * 3.14159265)) * drops[i].w;
  }
  o = c;
}`;

const DRAW = `#version 300 es
precision highp float;
uniform sampler2D water;
uniform sampler2D photo;
uniform sampler2D clouds;
uniform sampler2D originalPhoto;
uniform bool hasClouds;
uniform vec3 drift;     // current and next horizontal offsets, then crossfade progress
uniform vec2 texel;
uniform vec4 cover;     // box uv -> photo uv: uv * cover.xy + cover.zw (object-fit: cover)
uniform vec2 refract;   // refraction strength in box uv per unit of slope
uniform float shine;
in vec2 uv;
out vec4 o;
void main(){
  float l = texture(water, uv - vec2(texel.x, 0.)).r, r = texture(water, uv + vec2(texel.x, 0.)).r;
  float b = texture(water, uv - vec2(0., texel.y)).r, t = texture(water, uv + vec2(0., texel.y)).r;
  vec2 g = vec2(r - l, b - t);           // slope, y pointing down like the page
  g /= 1. + length(g) * 5.;              // soft limit: the touch point bends the photo gently, never tears it
  vec2 box = vec2(uv.x, 1. - uv.y) + g * refract;
  vec2 photoUV = box * cover.xy + cover.zw;
  vec3 c = texture(photo, photoUV).rgb;
  if (hasClouds) {
    vec4 first = texture(clouds, photoUV - vec2(drift.x, 0.)) * (1. - drift.z);
    vec4 second = texture(clouds, photoUV - vec2(drift.y, 0.)) * drift.z;
    vec4 cloud = first + second;
    vec3 movingSky = c * (1. - cloud.a) + cloud.rgb;
    float edge = min(photoUV.x, 1. - photoUV.x);
    float sideBlend = clamp((edge - ${HERO_SKY_FADE.edgeStart}) / (${HERO_SKY_FADE.edgeEnd} - ${HERO_SKY_FADE.edgeStart}), 0., 1.);
    float groundBlend = clamp((${HERO_SKY_FADE.horizonEnd} - photoUV.y) / (${HERO_SKY_FADE.horizonEnd} - ${HERO_SKY_FADE.horizonStart}), 0., 1.);
    c = mix(texture(originalPhoto, photoUV).rgb, movingSky, sideBlend * groundBlend);
  }
  // light from the upper left: crests facing it brighten a little, the far side darkens less
  float f = dot(g, vec2(-.6, -.8)) * shine;
  c = mix(c, vec3(1.), clamp(f, 0., .14));
  c *= 1. - clamp(-f * .5, 0., .05);
  o = vec4(c, 1.);
}`;

const STEPS_PER_SEC = 120;
/** energy left when the canvas starts fading out, and when the water counts as still */
const ENERGY_FADE = 0.4;
const ENERGY_STILL = 0.2;
const DAMPING = 0.993;
/** canvas resolution cap */
const MAX_DPR = 1.5;
/** simulation cell in CSS px, and the most cells along the long side */
const CELL = 4;
const MAX_CELLS = 320;
/** a finger-sized touch: radius in CSS px, and how deep it presses */
const DROP_R = 14;
const DROP = 0.5;
/** one touch = a finger dipping and bobbing back: [delay in steps, strength × DROP] → a few rings */
const PULSES: [number, number][] = [
  [0, 1],
  [9, -0.7],
  [18, 0.4],
];

function compile(gl: WebGL2RenderingContext, vs: string, fs: string) {
  const prog = gl.createProgram()!;
  for (const [type, src] of [
    [gl.VERTEX_SHADER, vs],
    [gl.FRAGMENT_SHADER, fs],
  ] as const) {
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    gl.attachShader(prog, sh);
  }
  gl.bindAttribLocation(prog, 0, "p");
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error("water: " + gl.getProgramInfoLog(prog));
  const u = (n: string) => gl.getUniformLocation(prog, n);
  return { prog, u };
}

/** "50% 100%" → [0.5, 1]; anything not in % falls back to the centre. */
function objectPosition(img: HTMLImageElement): [number, number] {
  const parts = getComputedStyle(img).objectPosition.split(/\s+/);
  const pct = (v: string | undefined) => (v && v.endsWith("%") ? parseFloat(v) / 100 : 0.5);
  return [pct(parts[0]), pct(parts[1])];
}

function photoTexture(gl: WebGL2RenderingContext, image: HTMLImageElement, premultiply = false) {
  const texture = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return texture;
}

export class Water {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private step: ReturnType<typeof compile>;
  private draw: ReturnType<typeof compile>;
  private tex: WebGLTexture[] = [];
  private fbo: WebGLFramebuffer[] = [];
  private photo: WebGLTexture;
  private clouds: WebGLTexture | null;
  private originalPhoto: WebGLTexture | null;
  private cur = 0;
  private gw: number;
  private gh: number;
  private dropR: number;
  /** x, y (sim uv), strength, steps to wait */
  private pending: [number, number, number, number][] = [];
  private acc = 0;
  /** rough amplitude still in the water: +1 per drop, damped each step */
  private energy = 0;
  private shown = 0;
  private lost = false;

  /** Returns null when WebGL2 or a renderable half-float target isn't available. */
  static create(layer: HTMLElement, img: HTMLImageElement, sky: HeroSky | null): Water | null {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      premultipliedAlpha: false,
      preserveDrawingBuffer: false,
    });
    if (!gl) return null;
    if (!gl.getExtension("EXT_color_buffer_half_float") && !gl.getExtension("EXT_color_buffer_float")) {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
    try {
      return new Water(canvas, gl, layer, img, sky);
    } catch {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
      return null;
    }
  }

  private constructor(
    canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, layer: HTMLElement, img: HTMLImageElement,
    private readonly sky: HeroSky | null,
  ) {
    this.canvas = canvas;
    this.gl = gl;
    const W = layer.offsetWidth,
      H = layer.offsetHeight,
      dpr = Math.min(devicePixelRatio || 1, MAX_DPR);
    canvas.width = Math.max(1, Math.round(W * dpr));
    canvas.height = Math.max(1, Math.round(H * dpr));
    canvas.className = "ripple";
    canvas.setAttribute("aria-hidden", "true");

    const cell = Math.max(CELL, Math.max(W, H) / MAX_CELLS);
    this.gw = Math.max(8, Math.round(W / cell));
    this.gh = Math.max(8, Math.round(H / cell));
    this.dropR = Math.max(DROP_R / W, 1.5 / this.gw);

    // full-screen triangle
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    // two state buffers
    for (let i = 0; i < 2; i++) {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, this.gw, this.gh, 0, gl.RGBA, gl.HALF_FLOAT, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const f = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("water: no float target");
      this.tex.push(t);
      this.fbo.push(f);
    }
    this.clear();

    const plate = sky?.plate ?? img;
    this.photo = photoTexture(gl, plate);
    this.clouds = sky ? photoTexture(gl, sky.clouds, true) : null;
    this.originalPhoto = sky ? photoTexture(gl, img) : null;

    this.step = compile(gl, VERT, STEP);
    this.draw = compile(gl, VERT, DRAW);

    // object-fit: cover with the img's object-position
    const iw = plate.naturalWidth,
      ih = plate.naturalHeight,
      sc = Math.max(W / iw, H / ih),
      dw = iw * sc,
      dh = ih * sc,
      [px, py] = objectPosition(img);
    gl.useProgram(this.draw.prog);
    gl.uniform1i(this.draw.u("water"), 0);
    gl.uniform1i(this.draw.u("photo"), 1);
    gl.uniform1i(this.draw.u("clouds"), this.clouds ? 2 : 1);
    gl.uniform1i(this.draw.u("originalPhoto"), this.originalPhoto ? 3 : 1);
    gl.uniform1i(this.draw.u("hasClouds"), Number(Boolean(this.clouds)));
    gl.uniform2f(this.draw.u("texel"), 1 / this.gw, 1 / this.gh);
    gl.uniform4f(this.draw.u("cover"), W / dw, H / dh, (-(W - dw) * px) / dw, (-(H - dh) * py) / dh);
    // slope → displacement in CSS px (at most about 14px at the touch point), whatever the photo size
    gl.uniform2f(this.draw.u("refract"), 70 / W, 70 / H);
    gl.uniform1f(this.draw.u("shine"), 1.6);

    gl.useProgram(this.step.prog);
    gl.uniform1i(this.step.u("s"), 0);
    gl.uniform2f(this.step.u("texel"), 1 / this.gw, 1 / this.gh);
    gl.uniform1f(this.step.u("damping"), DAMPING);
    gl.uniform1f(this.step.u("aspect"), this.gw / this.gh);

    canvas.addEventListener("webglcontextlost", () => (this.lost = true));
  }

  get alive() {
    return !this.lost && !this.gl.isContextLost();
  }

  /** still water: nothing left worth drawing */
  get still() {
    return this.energy < ENERGY_STILL && this.pending.length === 0;
  }

  private clear() {
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 0);
    for (const f of this.fbo) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  /** A touch at (x, y) in 0..1 of the layer box (y down). */
  drop(x: number, y: number) {
    if (this.still) this.clear(); // start from perfectly flat water
    for (const [at, s] of PULSES) this.pending.push([x, 1 - y, s * DROP, at]);
    this.energy = Math.min(this.energy + 1, 3);
  }

  /** Advance the water by dt seconds and draw it. */
  frame(dt: number) {
    if (!this.alive) return;
    const gl = this.gl;
    this.acc = Math.min(this.acc + dt * STEPS_PER_SEC, 6);
    let n = Math.floor(this.acc);
    if (n === 0 && this.pending.some((d) => d[3] <= 0)) n = 1; // a touch lands on this frame
    this.acc -= n;

    gl.viewport(0, 0, this.gw, this.gh);
    gl.useProgram(this.step.prog);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < n; i++) {
      const ds: typeof this.pending = [];
      this.pending = this.pending.filter((d) => (d[3]-- <= 0 && ds.length < 4 ? (ds.push(d), false) : true));
      gl.uniform1i(this.step.u("nDrops"), ds.length);
      if (ds.length) {
        const u = new Float32Array(16);
        ds.forEach(([x, y, s], j) => u.set([x, y, this.dropR, s], j * 4));
        gl.uniform4fv(this.step.u("drops"), u);
      }
      gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo[1 - this.cur]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      this.cur = 1 - this.cur;
      this.energy *= DAMPING;
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.useProgram(this.draw.prog);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex[this.cur]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.photo);
    if (this.sky && this.clouds && this.originalPhoto) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, this.clouds);
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.originalPhoto);
      gl.uniform3f(this.draw.u("drift"), this.sky.shift, this.sky.nextShift, this.sky.blend);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // fade the canvas in fast on a touch and out as the water calms (about 1.1s to 1.9s after a
    // single tap), so the <img> takes over seamlessly
    const e = Math.min(1, Math.max(0, (this.energy - ENERGY_STILL) / (ENERGY_FADE - ENERGY_STILL)));
    const target = e * e * (3 - 2 * e);
    this.shown += (target - this.shown) * (target > this.shown ? 0.5 : 0.15);
    if (this.still) this.shown = 0;
    this.canvas.style.opacity = this.shown.toFixed(3);
  }

  dispose() {
    this.canvas.remove();
    if (!this.gl.isContextLost()) this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.lost = true;
  }
}
