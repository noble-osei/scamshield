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
import { isClockAttached, readScroll, subscribeClock } from '../../motion/scroll-clock';
import { isShieldDebug } from './fps-guard';
import {
  CAMERA_FOV_DEG,
  CAMERA_Z,
  CROSSFADE_MS,
  MAX_MOTION_STEP_S,
  IDLE_DEG_PER_S,
  floatOffset,
  type MotionState,
  createReadyGate,
  initialDpr,
  motionRamp,
  nextDpr,
  stepDprWindow,
} from './motion';
import { STREAKS, STREAK_DEPTH, STREAK_INTENSITY, STREAK_WIDTH } from './inclusions';
import { createShieldGeometry } from './shield-geometry';

const DEG = Math.PI / 180;
const IDLE_SPEED = IDLE_DEG_PER_S * DEG; // rad/s, design.md §7.2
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
  /** Float/pointer state shared with the CSS poster (written by `startHeroMotion`). */
  motion: { current: MotionState };
  /** True from the moment the canvas starts fading in; the idle spin ramp starts here (after the crossfade). */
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

/** Faint accent streaks inside the glass (contained in the silhouette: see inclusions.ts). */
function Inclusions({ accent }: { accent: string }) {
  const color = useMemo(() => new Color(accent).multiplyScalar(STREAK_INTENSITY), [accent]);
  return (
    <>
      {STREAKS.map((st) => (
        <mesh key={st.angle} position={[st.x, st.y, st.z]} rotation={[0, 0, st.angle]}>
          <boxGeometry args={[STREAK_WIDTH, st.len, STREAK_DEPTH]} />
          <meshBasicMaterial color={color} toneMapped={false} />
        </mesh>
      ))}
    </>
  );
}

function Shield({
  poster,
  revealed,
  motion,
  onReady,
  accent,
}: Pick<SceneProps, 'poster' | 'revealed' | 'motion'> & { onReady: () => void; accent: string }) {
  const group = useRef<Group>(null);
  const geometry = useMemo(() => createShieldGeometry(), []);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  // Length of the hero exit in px (60% of the hero), cached: reading layout every frame is costly.
  const exitSpan = useRef(1);
  const idle = useRef(POSTER_POSE.y); // start where the poster is posed so the handoff does not jump
  // Ms since the reveal, accumulated from frame deltas: R3F resets clock.elapsedTime when the
  // frameloop pauses/resumes (hero off-screen), so the clock cannot be used as a timeline.
  const sinceRevealMs = useRef(0);
  const revealedRef = useRef(revealed);
  const firstFrame = useRef(false);
  const frameCount = useRef(0);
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
    const hero = document.querySelector<HTMLElement>('[data-hero]');
    const measure = () => {
      exitSpan.current = Math.max(1, (hero?.offsetHeight ?? window.innerHeight) * 0.6);
    };
    measure();
    if (!hero || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(hero);
    return () => ro.disconnect();
  }, [poster]);

  useFrame((state, delta) => {
    const g = group.current;
    if (!g) return;
    if (!firstFrame.current) {
      firstFrame.current = true;
      debugLog({
        firstFrame: { deltaMs: Math.round(delta * 1000), elapsedS: state.clock.elapsedTime },
      });
    }
    if (poster) {
      g.rotation.set(POSTER_POSE.x, POSTER_POSE.y, 0);
    } else {
      // `delta` is the true frame gap; only the motion is capped (the governor needs the real one).
      const step = Math.min(delta, MAX_MOTION_STEP_S);
      if (revealedRef.current) sinceRevealMs.current += step * 1000;
      // Motion eases in after the crossfade (design.md §7.2); scroll pose below is never delayed.
      const sinceReveal = Math.max(0, sinceRevealMs.current - CROSSFADE_MS);
      const ramp = motionRamp(sinceReveal);

      // Tilt, parallax and float come from the state the CSS poster already follows, so the
      // first revealed frame equals the poster's current pose. Only the spin ramps in.
      const m = motion.current;
      idle.current += IDLE_SPEED * ramp * step;

      // Scroll is never ramped: if the scene becomes ready mid-scroll it starts at the current pose.
      // The value Lenis smoothed in this same tick (scroll-clock.ts), never a stale event value.
      const s = MathUtils.clamp(readScroll() / exitSpan.current, 0, 1);
      g.rotation.set(POSTER_POSE.x + m.tiltX, idle.current + m.tiltY + s * EXIT_ROTATION, 0);
      g.position.x = m.px;
      g.position.y = -m.py + floatOffset(m.floatT);
      g.position.z = -s * EXIT_PUSH_BACK;
      frameCount.current += 1;
      if (frameCount.current === 240) {
        // ~4 s in: is the scene advancing, and is the spin running? (?shield=debug only)
        debugLog({
          sample: {
            deltaMs: Math.round(delta * 1000),
            revealed: revealedRef.current,
            sinceRevealMs: Math.round(sinceRevealMs.current),
            ramp: Number(ramp.toFixed(2)),
            spinDeg: Math.round((idle.current / DEG) % 360),
            scroll: Number(s.toFixed(2)),
            lenisClock: isClockAttached(),
          },
        });
      }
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
          roughness={0.08}
          chromaticAberration={0.04}
          ior={1.4}
          anisotropicBlur={0.03}
          distortion={0.05}
          distortionScale={0.4}
          temporalDistortion={0}
          samples={4}
          resolution={384}
          clearcoat={1}
          clearcoatRoughness={0.1}
          envMapIntensity={1.4}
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
  { position: [5.5, 0, 3], size: [2.4, 9], intensity: 3 }, // tall fill, right
  { position: [0, 6, -2], size: [6, 6], intensity: 4 }, // overhead
  { position: [0, -4, 5], size: [10, 2], intensity: 2.5 }, // low front bounce
  { position: [4, 2, -5], size: [1.2, 7], intensity: 2, accent: true }, // accent rim (kept low: at grazing angles it floods the side wall)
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
      <pointLight position={[3.5, 1.5, -3]} color={accent} intensity={8} distance={14} decay={2} />
    </>
  );
}

/**
 * Renders the scene from the shared scroll clock instead of R3F's own rAF loop, so the shield is
 * drawn in the same tick as Lenis and the poster motion and sees the same scroll value
 * (scroll-clock.ts). `frameloop="never"` + `advance`. While the hero is off-screen nothing is
 * drawn. The scene's time only moves while it renders, in steps of at most 100 ms, so a long pause
 * (tab hidden, hero off-screen) never produces a jump.
 */
function ClockDriver({ active }: { active: boolean }) {
  const advance = useThree((s) => s.advance);
  const activeRef = useRef(active);
  const time = useRef(0);
  const first = useRef(true);
  useEffect(() => {
    activeRef.current = active;
  }, [active]);
  useEffect(
    () =>
      subscribeClock((_now, dt) => {
        if (!activeRef.current) return;
        // The TRUE elapsed time: R3F derives each frame's `delta` from it, and the fps governor
        // needs real gaps. (Motion caps its own step: see MAX_MOTION_STEP_S.)
        time.current += dt;
        if (first.current) {
          first.current = false;
          debugLog({ firstAdvance: { t: time.current, dtMs: Math.round(dt * 1000) } });
        }
        advance(time.current); // seconds
      }),
    [advance],
  );
  return null;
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
    const fps = stepDprWindow(win.current, delta);
    if (fps === null) return;
    const next = nextDpr(current, fps);
    if (next < current) onStepDown(next, fps);
  });
  return null;
}

export default function ShieldScene({ active, poster, revealed, motion, onReady }: SceneProps) {
  const accent = useMemo(() => readAccent(), []);
  const [dpr, setDpr] = useState(() => initialDpr(window.devicePixelRatio));
  const [governed, setGoverned] = useState(false);
  return (
    <Canvas
      dpr={dpr}
      // Poster capture draws on its own; the live scene is stepped by the shared clock (ClockDriver).
      frameloop={poster ? 'always' : 'never'}
      camera={{ position: [0, 0, CAMERA_Z], fov: CAMERA_FOV_DEG }}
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
      {poster ? null : <ClockDriver active={active} />}
      <Shield
        poster={poster}
        revealed={revealed}
        motion={motion}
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
