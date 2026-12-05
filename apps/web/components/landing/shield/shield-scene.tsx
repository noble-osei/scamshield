'use client';

import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
// Deep import on purpose: the drei index (and its Environment/Float helpers) pulls in
// loaders and utilities we don't use, which blew the 250 KB gzip budget.
import { MeshTransmissionMaterial } from '@react-three/drei/core/MeshTransmissionMaterial.js';
import {
  Color,
  DoubleSide,
  MathUtils,
  Mesh,
  MeshBasicMaterial,
  PMREMGenerator,
  PlaneGeometry,
  Scene,
  type Group,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { createShieldGeometry } from './shield-geometry';

const DEG = Math.PI / 180;
const IDLE_SPEED = 6 * DEG; // rad/s, design.md §7.2
const MAX_TILT = 8 * DEG;
const EXIT_ROTATION = 30 * DEG;
const EXIT_PUSH_BACK = 1.4;
/** Fixed pose used when capturing the static poster. */
const POSTER_POSE = { y: -0.42, x: 0.1 };

type SceneProps = {
  /** Pause rendering while the hero is off-screen. */
  active: boolean;
  /** Render one fixed, non-animated frame (poster capture). */
  poster: boolean;
  /** Called once the first frames have been drawn. */
  onReady: () => void;
};

function readAccent(): string {
  const v = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim();
  return v || 'aqua';
}

/** Thin accent light streaks embedded in the glass; they refract like inclusions in ice. */
function Inclusions({ accent }: { accent: string }) {
  const streaks = [
    { x: -0.25, y: 0.35, angle: 0.72, len: 1.9, z: 0.02 },
    { x: 0.3, y: -0.1, angle: -0.5, len: 1.4, z: -0.04 },
    { x: -0.05, y: -0.55, angle: 1.1, len: 1.1, z: 0.05 },
  ];
  return (
    <>
      {streaks.map((st) => (
        <mesh key={st.angle} position={[st.x, st.y, st.z]} rotation={[0, 0, st.angle]}>
          <boxGeometry args={[0.035, st.len, 0.03]} />
          <meshBasicMaterial color={accent} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

function Shield({
  poster,
  onReady,
  accent,
}: Pick<SceneProps, 'poster' | 'onReady'> & { accent: string }) {
  const group = useRef<Group>(null);
  const geometry = useMemo(() => createShieldGeometry(), []);
  const pointer = useRef({ x: 0, y: 0 });
  const scroll = useRef(0);
  const tilt = useRef({ x: 0, y: 0 });
  const idle = useRef(POSTER_POSE.y); // start where the poster is posed so the handoff does not jump
  const frames = useRef(0);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    if (poster) return;
    const onMove = (e: PointerEvent) => {
      pointer.current.x = (e.clientX / window.innerWidth) * 2 - 1;
      pointer.current.y = (e.clientY / window.innerHeight) * 2 - 1;
    };
    const hero = document.querySelector<HTMLElement>('[data-hero]');
    const onScroll = () => {
      const span = (hero?.offsetHeight ?? window.innerHeight) * 0.6;
      scroll.current = MathUtils.clamp(window.scrollY / span, 0, 1);
    };
    onScroll();
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('scroll', onScroll);
    };
  }, [poster]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    if (poster) {
      g.rotation.set(POSTER_POSE.x, POSTER_POSE.y, 0);
    } else {
      idle.current += IDLE_SPEED * delta;
      tilt.current.x = MathUtils.damp(tilt.current.x, pointer.current.y * MAX_TILT, 3, delta);
      tilt.current.y = MathUtils.damp(tilt.current.y, pointer.current.x * MAX_TILT, 3, delta);
      const s = scroll.current;
      g.rotation.set(tilt.current.x, idle.current + tilt.current.y + s * EXIT_ROTATION, 0);
      g.position.z = -s * EXIT_PUSH_BACK;
      g.position.y = Math.sin(state.clock.elapsedTime * 1.1) * 0.07; // gentle float
    }
    if (frames.current < 3 && ++frames.current === 3) onReady();
  });

  const body = (
    <group>
      <Inclusions accent={accent} />
      <mesh geometry={geometry}>
        <MeshTransmissionMaterial
          transmission={1}
          thickness={0.6}
          roughness={0.15}
          chromaticAberration={0.04}
          ior={1.4}
          anisotropicBlur={0.12}
          distortion={0.08}
          distortionScale={0.4}
          temporalDistortion={0}
          samples={6}
          resolution={poster ? 1024 : 512}
          clearcoat={1}
          clearcoatRoughness={0.1}
          envMapIntensity={1.8}
          emissive={accent}
          emissiveIntensity={0.015}
          backside
          backsideThickness={0.3}
        />
      </mesh>
    </group>
  );

  return <group ref={group}>{body}</group>;
}

type Softbox = {
  position: [number, number, number];
  size: [number, number];
  intensity: number;
  accent?: boolean;
};

const SOFTBOXES: Softbox[] = [
  { position: [-5, 4, 4], size: [9, 3], intensity: 6 }, // key, upper left
  { position: [5.5, 0, 3], size: [2.4, 9], intensity: 4.5 }, // tall fill, right
  { position: [0, 6, -2], size: [6, 6], intensity: 4 }, // overhead
  { position: [0, -4, 5], size: [10, 2], intensity: 2.5 }, // low front bounce
  { position: [4, 2, -5], size: [1.6, 9], intensity: 10, accent: true }, // accent rim
];

type StudioEnvironment = { texture: Texture; dispose: () => void };

function buildStudioEnvironment(gl: WebGLRenderer, accent: string): StudioEnvironment {
  const room = new Scene();
  room.background = new Color('black');
  const geometries: PlaneGeometry[] = [];
  const materials: MeshBasicMaterial[] = [];
  for (const box of SOFTBOXES) {
    const geometry = new PlaneGeometry(box.size[0], box.size[1]);
    const material = new MeshBasicMaterial({
      color: new Color(box.accent ? accent : 'white').multiplyScalar(box.intensity),
      side: DoubleSide,
      toneMapped: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.position.set(...box.position);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
    geometries.push(geometry);
    materials.push(material);
  }
  const pmrem = new PMREMGenerator(gl);
  const target = pmrem.fromScene(room, 0.04);
  pmrem.dispose();
  return {
    texture: target.texture,
    dispose: () => {
      target.dispose();
      geometries.forEach((g) => g.dispose());
      materials.forEach((m) => m.dispose());
    },
  };
}

/**
 * Dark studio built procedurally: a black room with a few emissive soft boxes, baked to a
 * PMREM environment map. No HDR file, no network fetch, none of drei's loaders.
 */
function Studio({ accent }: { accent: string }) {
  const gl = useThree((s) => s.gl);
  const env = useMemo(() => buildStudioEnvironment(gl, accent), [gl, accent]);
  useEffect(() => () => env.dispose(), [env]);

  return (
    <>
      <primitive object={env.texture} attach="environment" />
      <pointLight position={[3.5, 1.5, -3]} color={accent} intensity={40} distance={14} decay={2} />
    </>
  );
}

export default function ShieldScene({ active, poster, onReady }: SceneProps) {
  const accent = useMemo(() => readAccent(), []);
  return (
    <Canvas
      dpr={[1, 1.5]}
      frameloop={poster || active ? 'always' : 'never'}
      camera={{ position: [0, 0, 6.3], fov: 32 }}
      gl={{
        alpha: true,
        antialias: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: poster,
      }}
      onCreated={({ gl }) => gl.setClearAlpha(0)}
      aria-hidden="true"
    >
      <Studio accent={accent} />
      <Shield poster={poster} onReady={onReady} accent={accent} />
    </Canvas>
  );
}
