import { CanvasTexture, EquirectangularReflectionMapping, MeshPhysicalMaterial, RepeatWrapping,
  SRGBColorSpace, Vector2 } from 'three';

export function riverMaterial() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const context = canvas.getContext('2d')!;
  const pixels = context.createImageData(128, 128);
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      const u = x * Math.PI / 64;
      const v = y * Math.PI / 64;
      pixels.data.set([128 + 32 * Math.sin(3 * u + 2 * v) + 10 * Math.cos(7 * u - 3 * v),
        128 + 32 * Math.cos(4 * v - u) + 10 * Math.sin(7 * v + 3 * u), 248, 255], (x + 128 * y) * 4);
    }
  }
  context.putImageData(pixels, 0, 0);
  const normalMap = new CanvasTexture(canvas);
  normalMap.wrapS = normalMap.wrapT = RepeatWrapping;
  const sky = document.createElement('canvas');
  sky.width = 256;
  sky.height = 128;
  const skyContext = sky.getContext('2d')!;
  const gradient = skyContext.createLinearGradient(0, 0, 0, sky.height);
  gradient.addColorStop(0, '#506a8c');
  gradient.addColorStop(0.35, '#a7bdd3');
  gradient.addColorStop(0.49, '#e0e7eb');
  gradient.addColorStop(0.54, '#4b627b');
  gradient.addColorStop(1, '#233848');
  skyContext.fillStyle = gradient;
  skyContext.fillRect(0, 0, sky.width, sky.height);
  const environment = new CanvasTexture(sky);
  environment.mapping = EquirectangularReflectionMapping;
  environment.colorSpace = SRGBColorSpace;
  return new MeshPhysicalMaterial({ color: '#2d5262', roughness: 0.2, metalness: 0,
    specularIntensity: 1, ior: 1.333, clearcoat: 0.55, clearcoatRoughness: 0.15,
    normalMap, normalScale: new Vector2(0.55, 0.55), envMap: environment,
    emissive: '#173346', emissiveIntensity: 0.15 });
}
