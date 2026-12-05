'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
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
import { isShieldDebug } from './fps-guard';
import {
  CROSSFADE_MS,
  DPR_WINDOW_MS,
  IDLE_DEG_PER_S,
  MAX_PARALLAX,
  MAX_TILT_DEG,
  POINTER_LAMBDA,
  createReadyGate,
  initialDpr,
  motionRamp,
  nextDpr,
  normalizePointer,
} from './motion';
import { createShieldGeometry } from './shield-geometry';

const DEG = Math.PI / 180;
const IDLE_SPEED = IDLE_DEG_PER_S * DEG; // rad/s, design.md §7.2
const MAX_TILT = MAX_TILT_DEG * DEG;
const EXIT_ROTATION = 30 * DEG;
const EXIT_PUSH_BACK = 1.4;
/**
 * Pose of the static poster. The live scene starts from exactly this pose (rotation, position,
 * camera, material) so the poster → 3D handoff has no visible jump.
 */
const POSTER_POSE = { y: -0.42, x: 0.1 };

type SceneProps = {
  /** Pause rendering while the hero is off-screen. */
  active: boolean;
  /** Render one fixed, non-animated frame (poster capture). */
  poster: boolean;
  /** True from the moment the canvas starts fading in; the idle spin and pointer ramp start here. */
  revealed: boolean;
  /** Called once shaders are compiled and frame times are stable. The canvas is still hidden. */
  onReady: (info: ReadyInfo) => void;
};

export type ReadyInfo = { dpr: number };

function debugLog(detail: Record<string, unknown>) {
  if (isShieldDebug(window.location.search)) console.info('[shield]', detail);
}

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
  revealed,
  onReady,
  accent,
}: Pick<SceneProps, 'poster' | 'revealed'> & { onReady: () => void; accent: string }) {
  const group = useRef<Group>(null);
  const geometry = useMemo(() => createShieldGeometry(), []);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // Raw client coordinates; mapped to the hero rect once per frame (one layout read).
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const hero = useRef<HTMLElement | null>(null);
  const scroll = useRef(0);
  const tilt = useRef({ x: 0, y: 0 });
  const parallax = useRef({ x: 0, y: 0 });
  const idle = useRef(POSTER_POSE.y); // start where the poster is posed so the handoff does not jump
  // Ms since the reveal, accumulated from frame deltas: R3F resets clock.elapsedTime when the
  // frameloop pauses/resumes (hero off-screen), so the clock cannot be used as a timeline.
  const sinceRevealMs = useRef(0);
  const revealedRef = useRef(revealed);
  const compiled = useRef(false);
  const readyDone = useRef(false);
  // Poster capture is scripted (software GL): only wait for compile + a few frames, not stability.
  const gate = useMemo(() => (poster ? createReadyGate(3, Infinity) : createReadyGate()), [poster]);

  useEffect(() => {
    revealedRef.current = revealed;
  }, [revealed]);

  // Pre-compile every shader before the first visible frame, so the stutter happens while the
  // canvas is still at opacity 0. compileAsync uses KHR_parallel_shader_compile when present.
  useEffect(() => {
    let cancelled = false;
    const t0 = performance.now();
    const done = () => {
      if (cancelled) return;
      compiled.current = true;
      debugLog({ shaderWarmupMs: Math.round(performance.now() - t0) });
    };
    const job =
      typeof gl.compileAsync === 'function'
        ? gl.compileAsync(scene, camera)
        : Promise.resolve(gl.compile(scene, camera));
    job.then(done, done);
    return () => {
      cancelled = true;
    };
  }, [gl, scene, camera]);

  useEffect(() => () => geometry.dispose(), [geometry]);

  useEffect(() => {
    if (poster) return;
    hero.current = document.querySelector<HTMLElement>('[data-hero]');
    const onMove = (e: PointerEvent) => {
      pointer.current = { x: e.clientX, y: e.clientY };
    };
    const onLeave = () => {
      pointer.current = null;
    };
    const onScroll = () => {
      const span = (hero.current?.offsetHeight ?? window.innerHeight) * 0.6;
      scroll.current = MathUtils.clamp(window.scrollY / span, 0, 1);
    };
    onScroll();
    const root = document.documentElement;
    window.addEventListener('pointermove', onMove, { passive: true });
    root.addEventListener('pointerleave', onLeave);
    window.addEventListener('blur', onLeave);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onMove);
      root.removeEventListener('pointerleave', onLeave);
      window.removeEventListener('blur', onLeave);
      window.removeEventListener('scroll', onScroll);
    };
  }, [poster]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    if (poster) {
      g.rotation.set(POSTER_POSE.x, POSTER_POSE.y, 0);
    } else {
      if (revealedRef.current) sinceRevealMs.current += Math.min(delta, 0.1) * 1000;
      // Motion eases in after the crossfade (design.md §7.2); scroll pose below is never delayed.
      const sinceReveal = Math.max(0, sinceRevealMs.current - CROSSFADE_MS);
      const ramp = motionRamp(sinceReveal);

      // Pointer relative to the hero section; outside it (or off the window) eases to neutral.
      let target: { x: number; y: number } | null = null;
      if (ramp > 0 && pointer.current) {
        const rect = hero.current?.getBoundingClientRect() ?? {
          left: 0,
          top: 0,
          width: window.innerWidth,
          height: window.innerHeight,
        };
        target = normalizePointer(pointer.current.x, pointer.current.y, rect);
      }
      const tx = (target?.x ?? 0) * ramp;
      const ty = (target?.y ?? 0) * ramp;

      idle.current += IDLE_SPEED * ramp * delta;
      tilt.current.x = MathUtils.damp(tilt.current.x, ty * MAX_TILT, POINTER_LAMBDA, delta);
      tilt.current.y = MathUtils.damp(tilt.current.y, tx * MAX_TILT, POINTER_LAMBDA, delta);
      parallax.current.x = MathUtils.damp(
        parallax.current.x,
        tx * MAX_PARALLAX,
        POINTER_LAMBDA,
        delta,
      );
      parallax.current.y = MathUtils.damp(
        parallax.current.y,
        ty * MAX_PARALLAX,
        POINTER_LAMBDA,
        delta,
      );

      // Scroll is never ramped: if the scene becomes ready mid-scroll it starts at the current pose.
      const s = scroll.current;
      g.rotation.set(
        POSTER_POSE.x + tilt.current.x,
        idle.current + tilt.current.y + s * EXIT_ROTATION,
        0,
      );
      g.position.x = parallax.current.x;
      // Float starts at 0 at the reveal (sin 0), matching the poster's offset.
      g.position.y = -parallax.current.y + Math.sin((sinceReveal / 1000) * 1.1) * 0.07 * ramp;
      g.position.z = -s * EXIT_PUSH_BACK;
    }
    if (!readyDone.current && compiled.current && gate.push(delta * 1000)) {
      readyDone.current = true;
      onReady();
    }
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
          samples={4}
          resolution={320}
          clearcoat={1}
          clearcoatRoughness={0.1}
          envMapIntensity={1.8}
          emissive={accent}
          emissiveIntensity={0.015}
          backside
          backsideResolution={160}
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

/**
 * Drops the render scale to 1 once, if the average fps over one second is under 55.
 * Frames after a long gap (tab hidden, scene paused) restart the window.
 */
function DprGovernor({
  enabled,
  current,
  onStepDown,
}: {
  enabled: boolean;
  current: number;
  onStepDown: (dpr: number, fps: number) => void;
}) {
  const win = useRef({ frames: 0, ms: 0 });
  useFrame((_, delta) => {
    if (!enabled) return;
    const w = win.current;
    if (delta > 0.25) {
      w.frames = 0;
      w.ms = 0;
      return;
    }
    w.frames += 1;
    w.ms += delta * 1000;
    if (w.ms < DPR_WINDOW_MS) return;
    const fps = (w.frames * 1000) / w.ms;
    w.frames = 0;
    w.ms = 0;
    const next = nextDpr(current, fps);
    if (next < current) onStepDown(next, fps);
  });
  return null;
}

export default function ShieldScene({ active, poster, revealed, onReady }: SceneProps) {
  const accent = useMemo(() => readAccent(), []);
  const [dpr, setDpr] = useState(() => initialDpr(window.devicePixelRatio));
  const [governed, setGoverned] = useState(false);
  return (
    <Canvas
      dpr={dpr}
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
      <Shield
        poster={poster}
        revealed={revealed}
        accent={accent}
        onReady={() => {
          setGoverned(!poster);
          onReady({ dpr });
        }}
      />
      {poster ? null : (
        <DprGovernor
          enabled={governed}
          current={dpr}
          onStepDown={(next, fps) => {
            debugLog({ dprStepDown: { from: dpr, to: next, fps: Math.round(fps) } });
            setDpr(next);
          }}
        />
      )}
    </Canvas>
  );
}
