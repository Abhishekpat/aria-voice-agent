import { FRAGMENT, VERTEX } from "./shader.ts";

/** Everything that decides how one frame looks. Positions and sizes are in canvas pixels. */
export interface View {
  middle: [number, number];
  radius: number;
  lean: [number, number];
  time: number;
  customer: number;
  aria: number;
  /** 0 is one drop, 1 is three small ones circling. */
  split: number;
  wordShown: number;
  stageColor: [number, number, number];
}

const NAMES = ["size", "middle", "radius", "lean", "time", "customer", "aria", "split", "wordShown", "stageColor"] as const;

/** Runs the shader. Throws if this computer cannot, and the caller then shows a still drop. */
export class DropRenderer {
  private readonly gl: WebGL2RenderingContext;
  private readonly at: Record<(typeof NAMES)[number], WebGLUniformLocation | null>;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false, powerPreference: "high-performance" });
    if (!gl) throw new Error("WebGL 2 is not available");
    this.gl = gl;

    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader); // freed together with the program
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || "The shader did not compile");
    gl.useProgram(program);
    this.at = Object.fromEntries(NAMES.map((name) => [name, gl.getUniformLocation(program, name)])) as typeof this.at;

    // One triangle that covers the whole canvas.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "corner");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);

    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    for (const [name, value] of [
      [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR],
      [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
    ] as const) gl.texParameteri(gl.TEXTURE_2D, name, value);
  }

  /** The picture of the big word, stretched over the whole stage. */
  setWord(picture: HTMLCanvasElement): void {
    const { gl } = this;
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
  }

  draw(view: View): void {
    const { gl, at } = this;
    const { width, height } = gl.canvas;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(at.size, width, height);
    gl.uniform2f(at.middle, view.middle[0], height - view.middle[1]); // WebGL counts from the bottom
    gl.uniform2f(at.lean, ...view.lean);
    gl.uniform3f(at.stageColor, ...view.stageColor);
    for (const name of ["radius", "time", "customer", "aria", "split", "wordShown"] as const) gl.uniform1f(at[name], view[name]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
