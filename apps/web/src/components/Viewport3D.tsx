import { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { Edges, OrbitControls } from '@react-three/drei';
import type { AssemblyBox, PanelRole } from '@panelura/contracts';
import { SCALE } from '@panelura/contracts';

const COLORS: Record<PanelRole, string> = {
  side: '#d9b98c',
  top: '#d9b98c',
  bottom: '#d9b98c',
  shelf: '#e6cba3',
  back: '#a98a62',
  door: '#efe3cf',
  plinth: '#8c7355',
  partition: '#d9b98c',
  drawerFront: '#efe3cf',
  drawerSide: '#cfae80',
  drawerEnd: '#cfae80',
  drawerBottom: '#a98a62',
  laminate: '#efe3cf',
  blindPanel: '#e8dcc6',
  filler: '#e8dcc6',
};

/** Fronts hide the interior; the "Doors" toggle hides them all. */
const FRONTS: PanelRole[] = ['door', 'drawerFront', 'blindPanel'];

/** Internal units (0.1 mm) to scene metres. */
const S = 1 / (SCALE * 1000);

export function Viewport3D({ boxes }: { boxes: AssemblyBox[] }) {
  const [exploded, setExploded] = useState(false);
  const [showDoors, setShowDoors] = useState(true);

  const maxX = Math.max(...boxes.map((b) => b.x + b.sx));
  const maxY = Math.max(...boxes.map((b) => b.y + b.sy));
  const maxZ = Math.max(...boxes.map((b) => b.z + b.sz));
  const centre = [maxX / 2, maxY / 2, maxZ / 2];
  const span = Math.max(maxX, maxY, maxZ) * S;

  return (
    <div className="viewport">
      <div className="viewport-tools">
        <label><input type="checkbox" checked={exploded} onChange={(e) => setExploded(e.target.checked)} /> Exploded</label>
        <label><input type="checkbox" checked={showDoors} onChange={(e) => setShowDoors(e.target.checked)} /> Doors &amp; fronts</label>
        <span className="hint">Drag to orbit · scroll to zoom · right-drag to pan</span>
      </div>
      <Canvas camera={{ position: [span * 1.3, span * 0.9, span * 1.6], fov: 40 }}>
        <ambientLight intensity={0.7} />
        <directionalLight position={[2, 3, 2]} intensity={1.2} />
        <group position={[-centre[0] * S, -centre[1] * S, -centre[2] * S]}>
          {boxes.filter((b) => showDoors || !FRONTS.includes(b.role)).map((b, i) => {
            const c = [b.x + b.sx / 2, b.y + b.sy / 2, b.z + b.sz / 2];
            const k = exploded ? 0.35 : 0;
            const pos: [number, number, number] = [
              (c[0] + (c[0] - centre[0]) * k) * S,
              (c[1] + (c[1] - centre[1]) * k) * S,
              (c[2] + (c[2] - centre[2]) * k) * S,
            ];
            return (
              <mesh key={`${b.panelId}-${i}`} position={pos}>
                <boxGeometry args={[b.sx * S, b.sy * S, b.sz * S]} />
                <meshStandardMaterial color={COLORS[b.role]} transparent={FRONTS.includes(b.role)} opacity={FRONTS.includes(b.role) ? 0.85 : 1} />
                <Edges color="#5a4632" />
              </mesh>
            );
          })}
        </group>
        <gridHelper args={[4, 40, '#bbb', '#ddd']} position={[0, -centre[1] * S, 0]} />
        <OrbitControls makeDefault />
      </Canvas>
    </div>
  );
}
