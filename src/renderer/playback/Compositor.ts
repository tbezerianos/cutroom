/**
 * WebGL2 compositor (spec §7.2): draws visible layers bottom-first into a canvas at project
 * aspect. Quads come from the shared layout math (layout.ts) so preview matches export.
 */
import type { ClipGeometry } from '@shared/render/layout';

export interface CompositeLayer {
  key: string;
  /** Video/image source, or null for a solid colour. */
  source: TexImageSource | null;
  /** Whether the source has a new frame to upload (videos: always while ready). */
  dirty: boolean;
  color?: [number, number, number];
  geometry: ClipGeometry;
}

const VERT = `#version 300 es
in vec2 a_pos;
in vec2 a_uv;
uniform vec2 u_frame;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = vec4(a_pos.x / u_frame.x * 2.0 - 1.0, 1.0 - a_pos.y / u_frame.y * 2.0, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision mediump float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform float u_opacity;
uniform int u_solid;
uniform vec3 u_color;
out vec4 outColor;
void main() {
  vec4 c = u_solid == 1 ? vec4(u_color, 1.0) : texture(u_tex, v_uv);
  outColor = c * u_opacity; // premultiplied
}`;

export class Compositor {
  private readonly gl: WebGL2RenderingContext;
  private readonly program: WebGLProgram;
  private readonly buffer: WebGLBuffer;
  private readonly textures = new Map<string, { tex: WebGLTexture; source: TexImageSource | null }>();
  private readonly loc: {
    pos: number;
    uv: number;
    frame: WebGLUniformLocation | null;
    opacity: WebGLUniformLocation | null;
    solid: WebGLUniformLocation | null;
    color: WebGLUniformLocation | null;
  };
  /** Layers drawn in the last frame (for tests). */
  lastLayerCount = 0;

  constructor(private readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      premultipliedAlpha: true,
      alpha: false,
      preserveDrawingBuffer: true,
    });
    if (!gl) throw new Error('WebGL2 is not available');
    this.gl = gl;
    this.program = link(gl, VERT, FRAG);
    this.buffer = gl.createBuffer();
    this.loc = {
      pos: gl.getAttribLocation(this.program, 'a_pos'),
      uv: gl.getAttribLocation(this.program, 'a_uv'),
      frame: gl.getUniformLocation(this.program, 'u_frame'),
      opacity: gl.getUniformLocation(this.program, 'u_opacity'),
      solid: gl.getUniformLocation(this.program, 'u_solid'),
      color: gl.getUniformLocation(this.program, 'u_color'),
    };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }

  render(layers: readonly CompositeLayer[], frameW: number, frameH: number): void {
    const gl = this.gl;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform2f(this.loc.frame, frameW, frameH);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(this.loc.pos);
    gl.enableVertexAttribArray(this.loc.uv);
    gl.vertexAttribPointer(this.loc.pos, 2, gl.FLOAT, false, 16, 0);
    gl.vertexAttribPointer(this.loc.uv, 2, gl.FLOAT, false, 16, 8);

    const used = new Set<string>();
    let drawn = 0;
    for (const layer of layers) {
      const g = layer.geometry;
      if (g.width <= 0 || g.height <= 0 || g.opacity <= 0) continue;
      if (layer.source) {
        const t = this.texture(layer.key);
        used.add(layer.key);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        if (layer.dirty) {
          try {
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, layer.source);
            t.source = layer.source;
          } catch {
            if (t.source === null) continue; // nothing uploaded yet
          }
        } else if (t.source === null) continue;
        gl.uniform1i(this.loc.solid, 0);
      } else {
        const [r, gg, b] = layer.color ?? [0, 0, 0];
        gl.uniform1i(this.loc.solid, 1);
        gl.uniform3f(this.loc.color, r, gg, b);
      }
      gl.uniform1f(this.loc.opacity, g.opacity);
      const [p0, p1, p2, p3] = g.corners;
      const [u0, u1, u2, u3] = g.uvs;
      // Two triangles: TL TR BR, TL BR BL.
      const data = new Float32Array([
        p0.x,
        p0.y,
        u0.x,
        u0.y,
        p1.x,
        p1.y,
        u1.x,
        u1.y,
        p2.x,
        p2.y,
        u2.x,
        u2.y,
        p0.x,
        p0.y,
        u0.x,
        u0.y,
        p2.x,
        p2.y,
        u2.x,
        u2.y,
        p3.x,
        p3.y,
        u3.x,
        u3.y,
      ]);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      drawn++;
    }
    this.lastLayerCount = drawn;
    for (const [key, t] of this.textures) {
      if (!used.has(key)) {
        gl.deleteTexture(t.tex);
        this.textures.delete(key);
      }
    }
  }

  hasTexture(key: string): boolean {
    return this.textures.get(key)?.source != null;
  }

  /** Average colour of a small region (tests/diagnostics), 0..255 RGBA. */
  sample(x: number, y: number): [number, number, number, number] {
    const gl = this.gl;
    const px = new Uint8Array(4);
    gl.readPixels(Math.round(x), Math.round(this.canvas.height - 1 - y), 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return [px[0]!, px[1]!, px[2]!, px[3]!];
  }

  dispose(): void {
    for (const t of this.textures.values()) this.gl.deleteTexture(t.tex);
    this.textures.clear();
  }

  private texture(key: string): { tex: WebGLTexture; source: TexImageSource | null } {
    let t = this.textures.get(key);
    if (!t) {
      const gl = this.gl;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t = { tex, source: null };
      this.textures.set(key, t);
    }
    return t;
  }
}

function link(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const compile = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
      throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
  gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
  return p;
}

/** '#rrggbb' → [r,g,b] 0..1. */
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
