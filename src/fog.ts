import { BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Mesh, ShaderMaterial } from 'three';
import type { Material } from 'three';
import { center, heightAt, hexKey, risePerFoot, tileSize } from './board';
import type { Hex } from './board';

const resolution = 768;
const transitionMs = 620;
const frameInterval = 1000 / 24;

function maskCanvas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = resolution;
  return canvas.getContext('2d')!;
}

function ease(value: number) {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
}

const fogSampling = `
  uniform sampler2D previousMask;
  uniform sampler2D nextMask;
  uniform float blend;
  uniform float seconds;
  uniform float density;
  uniform vec3 mist;
  uniform vec3 vapor;

  float fogHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float fogNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 s = f * f * (3.0 - 2.0 * f);
    return mix(mix(fogHash(i), fogHash(i + vec2(1.0, 0.0)), s.x),
      mix(fogHash(i + vec2(0.0, 1.0)), fogHash(i + vec2(1.0, 1.0)), s.x), s.y);
  }

  vec4 sampleBoardFog(vec2 uv) {
    vec2 flow = vec2(seconds * 0.021, seconds * -0.013);
    float bank = fogNoise(uv * vec2(13.0, 20.0) + flow);
    float streak = fogNoise(uv * vec2(8.0, 44.0) + 1.38 * flow);
    vec2 edge = uv + 0.0045 * vec2(bank - 0.5, streak - 0.5);
    float coverage = smoothstep(0.06, 0.96, mix(texture2D(previousMask, edge).a, texture2D(nextMask, edge).a, blend));
    if (coverage < 0.007) return vec4(0.0);
    float detail = fogNoise(uv * vec2(31.0, 49.0) - 0.67 * flow);
    float plume = smoothstep(0.28, 0.77, bank * 0.55 + detail * 0.25 + streak * 0.2);
    return vec4(mix(mist, vapor, plume * 0.72), coverage * density * mix(0.93, 1.0, plume));
  }
`;

export class GroundFog {
  private readonly previous = maskCanvas();
  private readonly next = maskCanvas();
  private readonly scratch = maskCanvas();
  private readonly previousTexture = new CanvasTexture(this.previous.canvas);
  private readonly nextTexture = new CanvasTexture(this.next.canvas);
  private readonly boardSize = { value: 28 };
  private readonly modelMaterials = new WeakMap<Material, Material>();
  private readonly material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: {
      previousMask: { value: this.previousTexture },
      nextMask: { value: this.nextTexture },
      blend: { value: 1 },
      seconds: { value: 0 },
      density: { value: 0.78 },
      mist: { value: new Color('#04070e') },
      vapor: { value: new Color('#192538') },
    },
    vertexShader: `
      varying vec2 maskUv;
      void main() {
        maskUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 maskUv;
      ${fogSampling}

      void main() {
        gl_FragColor = sampleBoardFog(maskUv);
        if (gl_FragColor.a == 0.0) discard;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  readonly mesh = new Mesh(new BufferGeometry(), this.material);
  private key = '';
  private changedAt = 0;
  private lastFrame = -Infinity;

  constructor() {
    this.mesh.renderOrder = 8;
    this.mesh.visible = false;
  }

  modelMaterial(source: Material): Material {
    const cached = this.modelMaterials.get(source);
    if (cached) return cached;

    const material = source.clone();
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, this.material.uniforms, { fogBoardSize: this.boardSize });
      shader.vertexShader = `
        varying vec2 boardFogUv;
        uniform float fogBoardSize;
        ${shader.vertexShader.replace('#include <project_vertex>', `
          #include <project_vertex>
          vec3 fogWorldPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
          boardFogUv = vec2(0.5) + vec2(fogWorldPosition.x, -fogWorldPosition.z) / fogBoardSize;
        `)}
      `;
      shader.fragmentShader = `
        varying vec2 boardFogUv;
        ${fogSampling}
        ${shader.fragmentShader.replace('#include <tonemapping_fragment>', `
          vec4 boardFog = sampleBoardFog(boardFogUv);
          gl_FragColor.rgb = mix(gl_FragColor.rgb, boardFog.rgb, boardFog.a);
          #include <tonemapping_fragment>
        `)}
      `;
    };
    this.modelMaterials.set(source, material);
    return material;
  }

  setBoard(cells: Hex[], radius: number, heights?: ReadonlyMap<string, number>) {
    const worldSize = (radius + 1) * 3.6;
    this.boardSize.value = worldSize;
    const positions: number[] = [];
    const uvs: number[] = [];
    for (const cell of cells) {
      const { x, z } = center(cell);
      const y = heightAt(cell, heights) * risePerFoot + 0.012;
      const vertex = (vx: number, vz: number) => {
        positions.push(vx, y, vz);
        uvs.push(0.5 + vx / worldSize, 0.5 - vz / worldSize);
      };
      for (let side = 0; side < 6; side++) {
        vertex(x, z);
        for (const corner of [side, side + 1]) {
          const angle = corner * Math.PI / 3;
          vertex(x + Math.sin(angle) * tileSize, z + Math.cos(angle) * tileSize);
        }
      }
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = new BufferGeometry();
    this.mesh.geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    this.mesh.geometry.setAttribute('uv', new Float32BufferAttribute(uvs, 2));
  }

  setDensity(density: number) {
    this.material.uniforms.density.value = Math.max(0, Math.min(1, density));
  }

  clear() {
    this.key = '';
    this.mesh.visible = false;
    this.previous.clearRect(0, 0, resolution, resolution);
    this.next.clearRect(0, 0, resolution, resolution);
    this.previousTexture.needsUpdate = this.nextTexture.needsUpdate = true;
    this.material.uniforms.blend.value = 1;
  }

  set(hidden: Hex[], reducedMotion: boolean): boolean {
    const key = hidden.map(hexKey).join(';');
    if (this.key === key) return false;
    const now = performance.now();
    const blend = this.material.uniforms.blend.value;
    // Capture the current blend so changing visibility mid-transition never flashes.
    this.scratch.clearRect(0, 0, resolution, resolution);
    this.scratch.globalCompositeOperation = 'lighter';
    this.scratch.globalAlpha = 1 - blend;
    this.scratch.drawImage(this.previous.canvas, 0, 0);
    this.scratch.globalAlpha = blend;
    this.scratch.drawImage(this.next.canvas, 0, 0);
    this.scratch.globalAlpha = 1;
    this.scratch.globalCompositeOperation = 'source-over';
    this.previous.clearRect(0, 0, resolution, resolution);
    this.previous.drawImage(this.scratch.canvas, 0, 0);

    this.scratch.clearRect(0, 0, resolution, resolution);
    this.scratch.beginPath();
    const scale = resolution / this.boardSize.value;
    for (const cell of hidden) {
      const { x, z } = center(cell);
      for (let side = 0; side < 6; side++) {
        const angle = side * Math.PI / 3;
        const px = resolution / 2 + (x + Math.sin(angle) * tileSize) * scale;
        const py = resolution / 2 + (z + Math.cos(angle) * tileSize) * scale;
        if (side === 0) this.scratch.moveTo(px, py);
        else this.scratch.lineTo(px, py);
      }
      this.scratch.closePath();
    }
    this.scratch.fillStyle = '#fff';
    this.scratch.fill();
    this.next.clearRect(0, 0, resolution, resolution);
    this.next.filter = `blur(${Math.max(3, scale * 0.23)}px)`;
    this.next.drawImage(this.scratch.canvas, 0, 0);
    this.next.filter = 'none';
    this.previousTexture.needsUpdate = this.nextTexture.needsUpdate = true;

    this.key = key;
    this.changedAt = now;
    this.lastFrame = -Infinity;
    this.material.uniforms.blend.value = reducedMotion ? 1 : 0;
    this.mesh.visible = hidden.length > 0 || !reducedMotion;
    return true;
  }

  tick(time: number, reducedMotion: boolean): boolean {
    if (!this.mesh.visible) return false;
    if (reducedMotion) {
      if (this.material.uniforms.blend.value === 1) return false;
      this.material.uniforms.blend.value = 1;
      this.mesh.visible = Boolean(this.key);
      return true;
    }
    if (time - this.lastFrame < frameInterval) return false;
    this.lastFrame = time;
    const blend = ease((time - this.changedAt) / transitionMs);
    this.material.uniforms.blend.value = blend;
    this.material.uniforms.seconds.value = time / 1000;
    if (!this.key && blend === 1) this.mesh.visible = false;
    return true;
  }
}
