import { PerformanceMonitor } from '@react-three/drei';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Bloom, EffectComposer, SMAA, ToneMapping } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useIsPresent } from 'framer-motion';
import { damp } from '@/components/scene/anim';
import { clampDt, SCENE_DEBUG } from '@/components/scene/debug';
import type { StopIcon } from '@/lib/types';
import { useReducedMotion } from '@/lib/useReducedMotion';
import { ESCENAS } from './escenas';

/** Desplazamiento de entrada de la cámara al cambiar de etapa (se amortigua hasta cero). */
const SALTO = new THREE.Vector3(0.6, 0.25, 1.4);

/** Resolución máxima del lienzo por tier (0 = calidad completa). */
const DPR_TIER = [2, 1.5, 1.25];

interface Etapa3DProps {
  icon: StopIcon;
  onListo?: () => void;
}

/** Fondo con degradado, niebla y luces de la etapa. */
function Ambiente({ cielo, noche = false }: { cielo: [string, string]; noche?: boolean }) {
  const scene = useThree((s) => s.scene);
  const invalidate = useThree((s) => s.invalidate);
  const [arriba, abajo] = cielo;

  useEffect(() => {
    const c = document.createElement('canvas');
    c.width = 4;
    c.height = 256;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createLinearGradient(0, 0, 0, 256);
      g.addColorStop(0, arriba);
      g.addColorStop(1, abajo);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 4, 256);
    }
    const textura = new THREE.CanvasTexture(c);
    textura.colorSpace = THREE.SRGBColorSpace;
    scene.background = textura;
    invalidate();
    return () => {
      scene.background = null;
      textura.dispose();
    };
  }, [scene, invalidate, arriba, abajo]);

  return (
    <>
      <fog attach="fog" args={[abajo, 16, 34]} />
      <hemisphereLight args={['#fff4e2', '#a27250', noche ? 0.75 : 1.05]} />
      <ambientLight intensity={0.25} color="#ffecd2" />
      <directionalLight position={[4, 7, 6]} intensity={noche ? 1.0 : 1.7} color={noche ? '#bcd0ff' : '#ffe6c0'} />
      <directionalLight position={[-4, 4, -5]} intensity={0.3} color="#cfdde0" />
      {noche && <directionalLight position={[0, 3, 8]} intensity={0.7} color="#ffd9a0" />}
    </>
  );
}

/**
 * Cámara de la etapa: entra con un empuje que se amortigua, deriva suave y un
 * leve parallax con el puntero dentro del lienzo. En formatos angostos se aleja.
 */
function Camara({
  camara,
  mira,
  reduced,
  icon,
}: {
  camara: [number, number, number];
  mira: [number, number, number];
  reduced: boolean;
  icon: StopIcon;
}) {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const aspecto = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const estado = useMemo(
    () => ({
      final: new THREE.Vector3(),
      mira: new THREE.Vector3(),
      empuje: new THREE.Vector3(),
      par: new THREE.Vector2(),
    }),
    [],
  );

  // al cambiar de etapa, la cámara parte un poco más lejos y llega con suavidad
  useEffect(() => {
    if (!reduced) estado.empuje.copy(SALTO);
    invalidate();
  }, [icon, reduced, estado, invalidate]);

  useFrame((state, rawDt) => {
    const dt = clampDt(rawDt);
    const t = state.clock.elapsedTime;
    const lejos = aspecto < 1.3 ? 1.18 : 1;
    estado.mira.set(mira[0], mira[1], mira[2]);
    estado.final.set(
      mira[0] + (camara[0] - mira[0]) * lejos,
      mira[1] + (camara[1] - mira[1]) * lejos,
      mira[2] + (camara[2] - mira[2]) * lejos,
    );
    if (reduced) {
      estado.empuje.set(0, 0, 0);
      estado.par.set(0, 0);
    } else {
      estado.empuje.x = damp(estado.empuje.x, 0, 2.2, dt);
      estado.empuje.y = damp(estado.empuje.y, 0, 2.2, dt);
      estado.empuje.z = damp(estado.empuje.z, 0, 2.2, dt);
      estado.par.x = damp(estado.par.x, state.pointer.x * 0.35, 3, dt);
      estado.par.y = damp(estado.par.y, state.pointer.y * 0.15, 3, dt);
    }
    const deriva = reduced ? 0 : Math.sin(t * 0.25) * 0.18;
    camera.position.set(
      estado.final.x + deriva + estado.par.x + estado.empuje.x,
      estado.final.y + estado.par.y + estado.empuje.y,
      estado.final.z + estado.empuje.z,
    );
    camera.lookAt(estado.mira);
  });

  return null;
}

/** Avisa una sola vez, tras el primer cuadro dibujado. */
function Listo({ onListo }: { onListo?: () => void }) {
  const hecho = useRef(false);
  useFrame(() => {
    if (hecho.current) return;
    hecho.current = true;
    onListo?.();
  });
  return null;
}

/**
 * Mapeo de tonos del renderer. Con postprocesado lo aplica el efecto ToneMapping
 * (el renderer queda en NoToneMapping, igual que hace EffectComposer); sin él, lo aplica el renderer.
 */
function Tonos({ post }: { post: boolean }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    gl.toneMapping = post ? THREE.NoToneMapping : THREE.NeutralToneMapping;
    gl.toneMappingExposure = 1.1;
    invalidate();
  }, [gl, post, invalidate]);
  return null;
}

/**
 * Postprocesado: Bloom en HDR → ToneMapping → SMAA (SMAA solo si no hay multisampling).
 */
function Post({ smaa, multisampling }: { smaa: boolean; multisampling: number }) {
  return (
    <EffectComposer multisampling={multisampling} enableNormalPass={false}>
      <Bloom mipmapBlur intensity={0.7} luminanceThreshold={1.2} luminanceSmoothing={0.25} radius={0.7} />
      <ToneMapping mode={ToneMappingMode.NEUTRAL} />
      {smaa ? <SMAA /> : <></>}
    </EffectComposer>
  );
}

/**
 * Lienzo 3D persistente de la etapa: no se desmonta al cambiar de etapa, solo
 * cambia la escena (key={icon}). Se detiene cuando no está a la vista.
 */
export default function Etapa3D({ icon, onListo }: Etapa3DProps) {
  const reduced = useReducedMotion();
  // mientras la etapa se despide (AnimatePresence), el lienzo deja de dibujar
  const isPresent = useIsPresent();
  const contenedor = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(true);
  // 0 = calidad completa, 1 = sin multisampling (SMAA), 2 = sin Bloom
  const forced = SCENE_DEBUG.forcedQuality;
  const [tier, setTier] = useState(() => forced ?? (window.innerWidth < 768 ? 1 : 0));
  const post = tier < 2 && !SCENE_DEBUG.noPost;
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, DPR_TIER[tier] ?? 1.25));

  useEffect(() => {
    const el = contenedor.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver(([entrada]) => setVisible(entrada?.isIntersecting ?? true), { rootMargin: '80px' });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  const def = ESCENAS[icon] ?? ESCENAS.estrella;
  const Escena = def.Escena;

  return (
    <div ref={contenedor} className="h-full w-full">
      <Canvas
        frameloop={isPresent && visible ? (reduced ? 'demand' : 'always') : 'never'}
        dpr={dpr}
        camera={{ position: [0, 2.1, 10], fov: 34, near: 1, far: 60 }}
        gl={{ antialias: true, powerPreference: 'high-performance', alpha: false, stencil: false }}
        onCreated={({ gl }) => {
          gl.toneMapping = THREE.NeutralToneMapping;
          gl.toneMappingExposure = 1.1;
        }}
        aria-hidden="true"
      >
        {/* la calidad solo baja: subir de nuevo por rendir bien hacía oscilar y caer al mínimo */}
        <PerformanceMonitor bounds={() => [28, 1000]} onDecline={() => forced === null && setTier((t) => Math.min(2, t + 1))}>
          <Suspense fallback={null}>
            <Ambiente cielo={def.cielo} noche={def.noche} />
            <Camara icon={icon} camara={def.camara} mira={def.mira} reduced={reduced} />
            <Escena key={icon} reduced={reduced} />
            <Listo onListo={onListo} />
          </Suspense>
          <Tonos post={post} />
          {post && <Post smaa={tier === 1} multisampling={tier === 0 ? 4 : 0} />}
        </PerformanceMonitor>
      </Canvas>
    </div>
  );
}
