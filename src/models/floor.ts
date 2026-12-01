import { CylinderGeometry, DodecahedronGeometry, Group, Mesh, MeshStandardMaterial } from 'three';

export function floorTile(rough = false) {
  const group = new Group();
  for (const [name, top, bottom, height, y, color] of [
    ['foundation', 0.998, 0.998, 0.44, -0.634, '#363c37'],
    ['side', 0.982, 0.982, 0.37, -0.241, '#555b55'],
    ['surface', 0.949, 0.982, 0.06, -0.03, rough ? '#a58c74' : '#9a9b95'],
  ] as const) {
    const mesh = new Mesh(new CylinderGeometry(top, bottom, height, 6),
      new MeshStandardMaterial({ color, roughness: 0.94 }));
    mesh.name = name;
    mesh.position.y = y;
    group.add(mesh);
  }
  if (rough) {
    const material = new MeshStandardMaterial({ color: '#8f7863', roughness: 1 });
    for (const [x, z, size] of [[-0.64, 0.27, 0.14], [-0.69, -0.05, 0.1], [0.61, -0.27, 0.16],
      [0.43, -0.48, 0.1], [0.21, 0.66, 0.14], [-0.03, 0.72, 0.085], [0.48, 0.42, 0.09]]) {
      const rock = new Mesh(new DodecahedronGeometry(size), material);
      rock.position.set(x, 0.032, z);
      rock.scale.set(1.18, 0.51, 0.9);
      rock.rotation.y = x * 4;
      group.add(rock);
    }
  }
  return group;
}
