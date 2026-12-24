import { useFrame } from '@react-three/fiber';
import { Fragment, useMemo, useRef, type ReactNode, type RefObject } from 'react';
import * as THREE from 'three';
import { Face } from '@/components/scene/characters/Face';
import { rngFor } from '@/components/scene/debug';
import { EMISSION, GEO, PALETTE, STAR_GEO, clamp01, glow, smooth, toon } from '@/components/scene/kit';

/**
 * Piezas 3D de las etapas del viaje (renos, trineo, Viejito, duendes, pino, casas y efectos).
 * Metros, Y arriba, origen en el suelo (y=0). Todo lo que "avanza" mira hacia +X
 * (trineo, renos) o hacia +Z (personajes), como la cámara de la etapa.
 * Materiales solo con toon() y glow() del kit (cacheados: nunca se mutan).
 */

export type Marcha = 'quieto' | 'trote' | 'vuelo';

export interface BrazosViejito {
  izq: number;
  der: number;
}

/**
 * Reloj de la escena que avanza solo con los frames (si la pestaña está en segundo plano, se detiene).
 * Con `reduced` devuelve un valor fijo para que la escena quede quieta.
 */
export function useReloj(reduced: boolean, quieto = 1.6): () => number {
  const segundos = useRef(0);
  useFrame((_, dt) => {
    segundos.current += Math.min(dt, 0.05);
  });
  return () => (reduced ? quieto : segundos.current);
}

const M = {
  renoCafe: toon(PALETTE.renoCafe),
  renoClaro: toon(PALETTE.renoClaro),
  asta: toon('#d9b98c'),
  negro: toon(PALETTE.negro),
  rojo: toon(PALETTE.rojo),
  oro: toon(PALETTE.oro),
  mejilla: toon(PALETTE.mejilla),
  blanco: toon(PALETTE.blanco),
  piel: toon(PALETTE.piel),
  pino: toon(PALETTE.pino),
  muerdago: toon(PALETTE.muerdago),
  madera: toon(PALETTE.madera),
  maderaOscura: toon(PALETTE.maderaOscura),
  crema: toon(PALETTE.crema),
  rojoBaya: toon(PALETTE.rojoBaya),
  gris: toon('#8a8f92'),
  noche: toon('#27355a'),
};

// ---------- Sombra ----------

const CIRCULO = new THREE.CircleGeometry(1, 32);
let texturaSombra: THREE.CanvasTexture | undefined;
const materialesSombra = new Map<number, THREE.MeshBasicMaterial>();

/** Textura radial suave (centro opaco, borde transparente), creada una sola vez. */
function texturaRadial(): THREE.CanvasTexture {
  if (!texturaSombra) {
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d');
    if (ctx) {
      const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
      g.addColorStop(0, 'rgba(255,255,255,1)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, 64, 64);
    }
    texturaSombra = new THREE.CanvasTexture(c);
  }
  return texturaSombra;
}

/** Material de la sombra por opacidad, cacheado en un Map. */
function materialSombra(op: number): THREE.MeshBasicMaterial {
  let m = materialesSombra.get(op);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: '#3a2418', map: texturaRadial(), transparent: true, opacity: op, depthWrite: false });
    materialesSombra.set(op, m);
  }
  return m;
}

/** Sombra blanda en el suelo: círculo plano de radio `r` en metros. Se escala con `scale` del grupo para hacerla elíptica. */
export function Sombra({ r = 0.5, op = 0.35, ...rest }: { r?: number; op?: number } & JSX.IntrinsicElements['group']) {
  const material = useMemo(() => materialSombra(op), [op]);
  return (
    <group {...rest}>
      <mesh rotation-x={-Math.PI / 2} position={[0, 0.012, 0]} geometry={CIRCULO} material={material} scale={r} />
    </group>
  );
}

// ---------- Reno ----------

const PATAS_RENO: [number, number, number][] = [
  [0.28, 0.8, 0.15],
  [0.28, 0.8, -0.15],
  [-0.28, 0.8, 0.15],
  [-0.28, 0.8, -0.15],
];
/** trote en diagonal: delantera izq. con trasera der. */
const FASE_TROTE = [0, Math.PI, Math.PI, 0];
/** galope: delanteras opuestas a traseras */
const FASE_VUELO = [0, 0, Math.PI, Math.PI];

/** Reno de pie, mirando hacia +X (alto ~1.75 con astas). */
export function Reno({
  seed,
  narizRoja = false,
  marcha = 'quieto',
  reduced,
  ...rest
}: { seed: number; narizRoja?: boolean; marcha?: Marcha; reduced: boolean } & JSX.IntrinsicElements['group']) {
  const reloj = useReloj(reduced);
  const cuerpo = useRef<THREE.Group>(null);
  const torso = useRef<THREE.Mesh>(null);
  const cabeza = useRef<THREE.Group>(null);
  const nariz = useRef<THREE.Mesh>(null);
  const patas = useRef<(THREE.Group | null)[]>([]);
  const rodillas = useRef<(THREE.Group | null)[]>([]);

  useFrame(() => {
    const amp = reduced ? 0 : 1;
    const t = reloj() + seed * 5;
    if (torso.current) torso.current.scale.set(0.52, 0.42 * (1 + Math.sin(t * 1.6) * 0.02 * amp), 0.5);
    if (cuerpo.current) {
      cuerpo.current.position.y = marcha === 'trote' ? Math.abs(Math.sin(t * 9)) * 0.06 * amp : 0;
      cuerpo.current.rotation.z = marcha === 'vuelo' ? Math.sin(t * 3) * 0.05 * amp : 0;
    }
    if (cabeza.current) cabeza.current.rotation.z = Math.sin(t * 1.3 + seed) * (marcha === 'quieto' ? 0.08 : 0.03) * amp;
    patas.current.forEach((g, i) => {
      if (!g) return;
      let rz = 0;
      let rodilla = 0;
      if (marcha === 'trote') {
        const fase = t * 9 + FASE_TROTE[i]!;
        rz = Math.sin(fase) * 0.38 * amp;
        // al volver la pata, la caña se dobla hacia atrás
        rodilla = -Math.max(0, -Math.cos(fase)) * 0.5 * amp;
      } else if (marcha === 'vuelo') {
        rz = Math.sin(t * 7 + FASE_VUELO[i]!) * 0.8 * amp;
      } else if (i === 1) {
        // una pata delantera rasca el suelo cada ~4 s
        const k = t % 4;
        rz = k < 0.9 ? Math.sin((k / 0.9) * Math.PI * 6) * 0.25 * amp : 0;
      }
      g.rotation.z = rz;
      const caña = rodillas.current[i];
      if (caña) caña.rotation.z = rodilla;
    });
    if (nariz.current && narizRoja) nariz.current.scale.setScalar(0.075 * (1 + Math.sin(t * 3) * 0.08 * amp));
  });

  return (
    <group {...rest}>
      {marcha !== 'vuelo' && <Sombra r={1.2} scale={[0.85, 1, 0.4]} />}
      <group ref={cuerpo}>
        {/* cuerpo */}
        <mesh ref={torso} position={[0, 0.92, 0]} rotation-z={Math.PI / 2} material={M.renoCafe} geometry={GEO.capsule} scale={[0.52, 0.42, 0.5]} />
        <mesh position={[0.05, 0.82, 0]} material={M.renoClaro} geometry={GEO.sphere} scale={[0.42, 0.2, 0.23]} />
        <mesh position={[-0.3, 0.95, 0]} material={M.renoCafe} geometry={GEO.sphere} scale={0.29} />
        <mesh position={[0.32, 0.97, 0]} material={M.renoCafe} geometry={GEO.sphere} scale={0.27} />
        {/* cuello */}
        <mesh position={[0.48, 1.2, 0]} rotation-z={-0.55} material={M.renoCafe} geometry={GEO.capsule} scale={[0.24, 0.28, 0.24]} />
        {/* collar rojo con cascabeles */}
        <group position={[0.44, 1.08, 0]} rotation-z={-0.55}>
          <mesh rotation-x={Math.PI / 2} material={M.rojo} geometry={GEO.thinTorus} scale={0.27} />
          {[0, 2.1, 4.2].map((a) => (
            <mesh key={a} position={[Math.cos(a) * 0.27, 0, Math.sin(a) * 0.27]} material={M.oro} geometry={GEO.sphereLow} scale={0.04} />
          ))}
        </group>
        {/* montura con borde dorado */}
        <mesh position={[0, 1.165, 0]} material={M.oro} geometry={GEO.box} scale={[0.44, 0.05, 0.48]} />
        <mesh position={[0, 1.17, 0]} material={M.rojo} geometry={GEO.box} scale={[0.42, 0.05, 0.46]} />
        {/* cola */}
        <mesh position={[-0.56, 1.05, 0]} material={M.renoClaro} geometry={GEO.sphere} scale={[0.09, 0.12, 0.08]} />
        {/* cabeza (copia de la cabeza del establo, mirando a +X) */}
        <group ref={cabeza} position={[0.64, 1.45, 0]}>
          <group rotation-y={Math.PI / 2}>
            <mesh material={M.renoCafe} geometry={GEO.sphere} scale={[0.25, 0.23, 0.24]} />
            <mesh position={[0, -0.07, 0.17]} material={M.renoClaro} geometry={GEO.sphere} scale={[0.15, 0.12, 0.15]} />
            <mesh
              ref={nariz}
              position={[0, -0.02, 0.31]}
              material={narizRoja ? glow('#ff2a3a', EMISSION.nose) : M.negro}
              geometry={GEO.sphere}
              scale={narizRoja ? 0.075 : 0.05}
            />
            <Face spread={0.1} eyeY={0.06} z={0.2} eyeSize={0.04} seed={seed} cheekY={-0.03} cheekSpread={0.17} />
            {/* orejas */}
            {[-1, 1].map((sx) => (
              <group key={sx} position={[sx * 0.2, 0.1, -0.03]} rotation-z={sx * -0.9}>
                <mesh position={[0, 0.08, 0]} material={M.renoCafe} geometry={GEO.sphere} scale={[0.05, 0.11, 0.035]} />
                <mesh position={[0, 0.08, 0.02]} material={M.mejilla} geometry={GEO.sphere} scale={[0.03, 0.07, 0.02]} />
              </group>
            ))}
            {/* astas: ramificadas, con puntas hacia los lados para verse de perfil */}
            {[-1, 1].map((sx) => (
              <group key={sx} position={[sx * 0.1, 0.2, -0.04]} rotation-z={sx * -0.35}>
                <mesh position={[0, 0.14, 0]} material={M.asta} geometry={GEO.capsule} scale={[0.05, 0.25, 0.05]} />
                <mesh position={[sx * 0.06, 0.2, 0]} rotation-z={sx * -0.9} material={M.asta} geometry={GEO.capsule} scale={[0.04, 0.12, 0.04]} />
                <mesh position={[sx * -0.03, 0.26, 0]} rotation-z={sx * 0.7} material={M.asta} geometry={GEO.capsule} scale={[0.035, 0.1, 0.035]} />
                <mesh position={[0, 0.24, 0.05]} rotation-x={0.7} material={M.asta} geometry={GEO.capsule} scale={[0.03, 0.1, 0.03]} />
                <mesh position={[0, 0.22, -0.05]} rotation-x={-0.7} material={M.asta} geometry={GEO.capsule} scale={[0.03, 0.1, 0.03]} />
              </group>
            ))}
          </group>
        </group>
        {/* patas: pivote arriba, caña con rodilla */}
        {PATAS_RENO.map((p, i) => (
          <group
            key={i}
            ref={(g) => {
              patas.current[i] = g;
            }}
            position={p}
          >
            <mesh position={[0, -0.2, 0]} material={M.renoCafe} geometry={GEO.capsule} scale={[0.13, 0.2, 0.13]} />
            <group
              ref={(g) => {
                rodillas.current[i] = g;
              }}
              position={[0, -0.36, 0]}
            >
              <mesh position={[0, -0.14, 0]} material={M.renoCafe} geometry={GEO.capsule} scale={[0.09, 0.18, 0.09]} />
              <mesh position={[0, -0.38, 0]} material={M.negro} geometry={GEO.cylinder} scale={[0.065, 0.1, 0.065]} />
            </group>
          </group>
        ))}
      </group>
    </group>
  );
}

// ---------- Trineo ----------

function crearGeoTrineo() {
  const patin = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      [
        [-1.15, 0.06],
        [-0.6, 0.04],
        [0.7, 0.04],
        [1.15, 0.12],
        [1.38, 0.42],
        [1.2, 0.62],
      ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
    ),
    64,
    0.035,
    8,
    false,
  );
  const forma = new THREE.Shape();
  forma.moveTo(-1.15, 0.4);
  forma.lineTo(0.75, 0.4);
  forma.quadraticCurveTo(1.05, 0.35, 1.12, 0.85);
  forma.lineTo(0.85, 0.72);
  forma.lineTo(0.35, 0.66);
  forma.lineTo(-0.25, 0.7);
  forma.lineTo(-0.7, 0.95);
  forma.quadraticCurveTo(-0.9, 1.4, -1.2, 1.45);
  forma.closePath();
  const casco = new THREE.ExtrudeGeometry(forma, {
    depth: 0.8,
    bevelEnabled: true,
    bevelThickness: 0.03,
    bevelSize: 0.03,
    bevelSegments: 2,
  });
  casco.translate(0, 0, -0.4);
  const borde = new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      [
        [-1.2, 1.45],
        [-0.7, 0.95],
        [-0.25, 0.7],
        [0.35, 0.66],
        [0.85, 0.72],
        [1.12, 0.85],
      ].map(([x, y]) => new THREE.Vector3(x, y, 0)),
    ),
    48,
    0.03,
    8,
    false,
  );
  return { patin, casco, borde };
}

/** Trineo de perfil, mirando hacia +X (2.4 m de largo). `children` se dibujan en su espacio (piso de carga en y=0.55). `volando` quita la sombra. */
export function Trineo({ children, volando = false, ...rest }: { children?: ReactNode; volando?: boolean } & JSX.IntrinsicElements['group']) {
  const geo = useMemo(crearGeoTrineo, []);
  return (
    <group {...rest}>
      {!volando && <Sombra r={0.9} scale={[1.5, 1, 0.65]} />}
      {[-0.42, 0.42].map((z) => (
        <Fragment key={z}>
          <mesh position={[0, 0, z]} geometry={geo.patin} material={M.oro} />
          {[-0.55, 0.05, 0.6].map((x) => (
            <mesh key={x} position={[x, 0.22, z]} material={M.oro} geometry={GEO.cylinder} scale={[0.04, 0.36, 0.04]} />
          ))}
          <mesh position={[0, 0, z]} geometry={geo.borde} material={M.oro} />
          <mesh position={[0.45, 0.84, z * 1.08]} material={M.oro} geometry={STAR_GEO} scale={0.13} />
        </Fragment>
      ))}
      <mesh geometry={geo.casco} material={M.rojo} />
      <mesh position={[-0.35, 0.75, 0]} material={M.pino} geometry={GEO.box} scale={[0.5, 0.14, 0.7]} />
      {children}
    </group>
  );
}

// ---------- Regalo ----------

/** Regalo envuelto con cintas cruzadas y moño. Origen en la base. `sinSombra` quita la sombra. */
export function Regalo({
  size,
  caja,
  cinta,
  sinSombra = false,
  ...rest
}: { size: [number, number, number]; caja: string; cinta: string; sinSombra?: boolean } & JSX.IntrinsicElements['group']) {
  const [sx, sy, sz] = size;
  const mCaja = useMemo(() => toon(caja), [caja]);
  const mCinta = useMemo(() => toon(cinta), [cinta]);
  const lado = Math.min(sx, sz);
  return (
    <group {...rest}>
      {!sinSombra && <Sombra r={Math.hypot(sx, sz) * 0.75} />}
      <mesh position={[0, sy / 2, 0]} material={mCaja} geometry={GEO.box} scale={[sx, sy, sz]} />
      {/* cintas cruzadas: 3 % más grandes que la caja y 14 % de ancho */}
      <mesh position={[0, sy / 2, 0]} material={mCinta} geometry={GEO.box} scale={[sx * 0.14, sy * 1.03, sz * 1.03]} />
      <mesh position={[0, sy / 2, 0]} material={mCinta} geometry={GEO.box} scale={[sx * 1.03, sy * 1.03, sz * 0.14]} />
      {/* moño */}
      <group position={[0, sy + 0.01, 0]}>
        {[-0.6, 0.6].map((a) => (
          <group key={a} rotation-y={a}>
            <mesh rotation-x={Math.PI / 2} material={mCinta} geometry={GEO.torus} scale={[lado * 0.22, lado * 0.22, lado * 0.09]} />
          </group>
        ))}
        <mesh material={mCinta} geometry={GEO.sphere} scale={lado * 0.09} />
      </group>
    </group>
  );
}

// ---------- Viejito Pascuero ----------

/**
 * Viejito Pascuero, de pie mide 1.9 m y mira hacia +Z.
 * `brazos` fija el ángulo de cada hombro (0 colgando, -1.5 al frente, -2.8 arriba);
 * `paso` balancea las piernas; `sentado` las dobla hacia adelante.
 */
export function Viejito({
  reduced,
  brazos,
  paso,
  sentado = false,
  children,
  ...rest
}: {
  reduced: boolean;
  brazos?: RefObject<BrazosViejito>;
  paso?: RefObject<number>;
  sentado?: boolean;
  children?: ReactNode;
} & JSX.IntrinsicElements['group']) {
  const reloj = useReloj(reduced);
  const torso = useRef<THREE.Group>(null);
  const piernaI = useRef<THREE.Group>(null);
  const piernaD = useRef<THREE.Group>(null);
  const hombroI = useRef<THREE.Group>(null);
  const hombroD = useRef<THREE.Group>(null);

  useFrame(() => {
    const amp = reduced ? 0 : 1;
    const t = reloj();
    if (torso.current) torso.current.scale.y = 1 + Math.sin(t * 1.8) * 0.012 * amp;
    const balanceo = Math.sin(paso?.current ?? 0) * 0.5;
    if (piernaI.current) piernaI.current.rotation.x = sentado ? -1.35 : balanceo;
    if (piernaD.current) piernaD.current.rotation.x = sentado ? -1.35 : -balanceo;
    const vaiven = Math.sin(t * 1.2) * 0.05 * amp;
    const b = brazos?.current;
    if (hombroI.current) hombroI.current.rotation.x = b ? b.izq : 0.15 + vaiven;
    if (hombroD.current) hombroD.current.rotation.x = b ? b.der : 0.15 - vaiven;
  });

  return (
    <group {...rest}>
      {!sentado && <Sombra r={0.5} />}
      {/* piernas y botas */}
      {[-1, 1].map((sx) => (
        <group key={sx} ref={sx < 0 ? piernaI : piernaD} position={[sx * 0.16, 0.62, 0]}>
          <mesh position={[0, -0.24, 0]} material={M.rojo} geometry={GEO.capsule} scale={[0.24, 0.22, 0.24]} />
          <mesh position={[sx * 0.01, -0.52, 0.05]} material={M.negro} geometry={GEO.sphere} scale={[0.13, 0.1, 0.19]} />
        </group>
      ))}
      {/* torso con respiración leve */}
      <group ref={torso}>
        <mesh position={[0, 0.92, 0]} material={M.rojo} geometry={GEO.sphere} scale={[0.42, 0.45, 0.38]} />
        {/* borde blanco vertical en la abertura del abrigo */}
        {[-0.2, 0.2].map((x) => (
          <mesh key={x} position={[x, 0.92, 0.33]} material={M.blanco} geometry={GEO.box} scale={[0.035, 0.46, 0.035]} />
        ))}
        {/* faldón blanco */}
        <mesh position={[0, 0.62, 0]} rotation-x={Math.PI / 2} material={M.blanco} geometry={GEO.torus} scale={[0.36, 0.36, 0.3]} />
        {/* cinturón con hebilla */}
        <mesh position={[0, 0.82, 0]} material={M.negro} geometry={GEO.cylinder} scale={[0.425, 0.1, 0.385]} />
        <mesh position={[0, 0.82, 0.385]} material={M.oro} geometry={GEO.box} scale={[0.14, 0.1, 0.04]} />
        {/* botones */}
        <mesh position={[0, 1.0, 0.37]} material={M.blanco} geometry={GEO.sphereLow} scale={0.025} />
        <mesh position={[0, 0.93, 0.38]} material={M.blanco} geometry={GEO.sphereLow} scale={0.025} />
      </group>
      {/* cabeza */}
      <group position={[0, 1.42, 0.02]}>
        <mesh material={M.piel} geometry={GEO.sphere} scale={[0.25, 0.25, 0.24]} />
        <Face spread={0.09} eyeY={0.05} z={0.225} eyeSize={0.032} seed={3} cheekY={-0.03} cheekSpread={0.15} />
        {/* nariz */}
        <mesh position={[0, 0, 0.26]} material={M.mejilla} geometry={GEO.sphere} scale={0.05} />
        {/* barba en abanico (hasta y=-0.41), segunda hilera y barba grande */}
        {[0, 1, 2, 3, 4, 5, 6].map((i) => (
          <mesh
            key={i}
            position={[(i - 3) * 0.06, -0.35 + 0.25 * (Math.abs(i - 3) / 3), 0.15]}
            material={M.blanco}
            geometry={GEO.sphereLow}
            scale={0.06}
          />
        ))}
        {[0, 1, 2, 3, 4].map((i) => (
          <mesh
            key={i}
            position={[(i - 2) * 0.07, -0.34 + 0.14 * (Math.abs(i - 2) / 2), 0.12]}
            material={M.blanco}
            geometry={GEO.sphereLow}
            scale={0.07}
          />
        ))}
        <mesh position={[0, -0.2, 0.1]} material={M.blanco} geometry={GEO.sphere} scale={[0.22, 0.22, 0.15]} />
        {/* bigote */}
        {[-1, 1].map((sx) => (
          <mesh key={sx} position={[sx * 0.07, -0.06, 0.25]} rotation-z={sx * -0.35} material={M.blanco} geometry={GEO.sphere} scale={[0.07, 0.025, 0.03]} />
        ))}
        {/* cejas */}
        {[-1, 1].map((sx) => (
          <mesh key={sx} position={[sx * 0.09, 0.105, 0.22]} rotation-z={sx * -0.2} material={M.blanco} geometry={GEO.sphere} scale={[0.08, 0.022, 0.025]} />
        ))}
        {/* pelo blanco lateral */}
        {[-1, 1].map((sx) => (
          <mesh key={sx} position={[sx * 0.23, -0.02, 0]} material={M.blanco} geometry={GEO.sphere} scale={[0.06, 0.12, 0.12]} />
        ))}
        {/* gorro */}
        <mesh position={[0, 0.15, 0]} rotation-x={Math.PI / 2} material={M.blanco} geometry={GEO.torus} scale={[0.23, 0.23, 0.3]} />
        <mesh position={[0, 0.33, -0.02]} rotation-z={-0.25} material={M.rojo} geometry={GEO.cone} scale={[0.22, 0.36, 0.22]} />
        <mesh position={[0.1, 0.46, -0.04]} material={M.blanco} geometry={GEO.sphere} scale={0.075} />
      </group>
      {/* brazos: pivote en el hombro */}
      {[-1, 1].map((sx) => (
        <group key={sx} ref={sx < 0 ? hombroI : hombroD} position={[sx * 0.36, 1.15, 0]}>
          <mesh position={[0, -0.22, 0]} material={M.rojo} geometry={GEO.capsule} scale={[0.18, 0.24, 0.18]} />
          <mesh position={[0, -0.44, 0]} material={M.blanco} geometry={GEO.sphere} scale={0.11} />
          <mesh position={[0, -0.54, 0]} material={M.pino} geometry={GEO.sphere} scale={0.1} />
        </group>
      ))}
      {children}
    </group>
  );
}

// ---------- Duende ----------

/** Gorro de duende: va siempre por fuera de la cabeza (esfera de 0.21) y la punta cae hacia un lado. */
const GORRO_DUENDE = (() => {
  const perfil: [number, number][] = [
    [0.226, 0.06],
    [0.222, 0.1],
    [0.202, 0.15],
    [0.17, 0.2],
    [0.132, 0.26],
    [0.096, 0.32],
    [0.062, 0.38],
    [0.03, 0.43],
    [0.001, 0.45],
  ];
  const g = new THREE.LatheGeometry(
    perfil.map(([r, y]) => new THREE.Vector2(r, y)),
    28,
  );
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const d = Math.max(0, p.getY(i) - 0.2);
    p.setX(i, p.getX(i) + d * d * 2.6);
    p.setY(i, p.getY(i) - d * d * 0.7);
  }
  g.computeVertexNormals();
  return g;
})();
/** Vuelta de piel del gorro, sobre la frente. */
const VUELTA_GORRO = new THREE.TorusGeometry(0.212, 0.036, 12, 32);

/** Duende de taller, mide 1.05 m y mira hacia +Z. */
export function Duende({
  seed,
  color,
  gorro,
  accion = 'quieto',
  reduced,
  ...rest
}: {
  seed: number;
  color: string;
  gorro: string;
  accion?: 'martillar' | 'saludar' | 'quieto';
  reduced: boolean;
} & JSX.IntrinsicElements['group']) {
  const reloj = useReloj(reduced);
  const mColor = useMemo(() => toon(color), [color]);
  const mGorro = useMemo(() => toon(gorro), [gorro]);
  const cuerpo = useRef<THREE.Group>(null);
  const brazoI = useRef<THREE.Group>(null);
  const brazoD = useRef<THREE.Group>(null);

  useFrame(() => {
    const amp = reduced ? 0 : 1;
    const t = reloj() + seed * 5;
    const C = cuerpo.current;
    const I = brazoI.current;
    const D = brazoD.current;
    if (!C || !I || !D) return;
    C.position.y = accion === 'saludar' ? Math.abs(Math.sin(t * 5)) * 0.05 * amp : 0;
    const vaiven = Math.sin(t * 2.2 + seed) * 0.08 * amp;
    if (accion === 'martillar') {
      // ciclo de 0.7 s: sube lento y baja rápido para golpear
      const p = (t % 0.7) / 0.7;
      const alza = p < 0.75 ? smooth(p / 0.75) : 1 - (p - 0.75) / 0.25;
      I.rotation.set(0.1 + vaiven, 0, 0);
      D.rotation.set(-0.4 - 1.9 * alza, 0, 0);
    } else if (accion === 'saludar') {
      I.rotation.set(0, 0, -0.15 + vaiven * 0.5);
      D.rotation.set(0, 0, 2.5 + Math.sin(t * 6) * 0.35 * amp);
    } else {
      I.rotation.set(0.05 + vaiven, 0, 0);
      D.rotation.set(0.05 - vaiven, 0, 0);
    }
  });

  return (
    <group {...rest}>
      <Sombra r={0.34} />
      <group ref={cuerpo}>
        {/* piernas y zapatos con punta */}
        {[-1, 1].map((sx) => (
          <group key={sx}>
            <mesh position={[sx * 0.08, 0.12, 0]} material={mColor} geometry={GEO.capsule} scale={[0.05, 0.06, 0.05]} />
            <mesh position={[sx * 0.08, 0.03, 0.04]} material={M.negro} geometry={GEO.sphere} scale={[0.07, 0.045, 0.11]} />
            <mesh position={[sx * 0.08, 0.03, 0.14]} rotation-x={Math.PI / 2} material={M.negro} geometry={GEO.cone} scale={[0.03, 0.07, 0.03]} />
          </group>
        ))}
        {/* torso */}
        <mesh position={[0, 0.36, 0]} material={mColor} geometry={GEO.capsule} scale={[0.3, 0.2, 0.26]} />
        {/* cuello zigzag */}
        <mesh position={[0, 0.56, 0]} rotation-x={Math.PI / 2} material={M.crema} geometry={GEO.torus} scale={[0.16, 0.16, 0.08]} />
        {/* cabeza grande */}
        <group position={[0, 0.72, 0]}>
          <mesh material={M.piel} geometry={GEO.sphere} scale={0.21} />
          <Face spread={0.08} eyeY={0.02} z={0.19} eyeSize={0.032} seed={seed} mouthY={-0.08} cheekY={-0.03} />
          {/* orejas en punta */}
          {[-1, 1].map((sx) => (
            <mesh key={sx} position={[sx * 0.2, -0.01, 0]} rotation-z={sx * -1.4} material={M.piel} geometry={GEO.cone} scale={[0.05, 0.14, 0.05]} />
          ))}
          {/* gorro calzado hasta la frente, con vuelta de piel y cascabel en la punta caída */}
          <group rotation={[-0.16, 0, -0.08]}>
            <mesh material={mGorro} geometry={GORRO_DUENDE} />
            <mesh position={[0, 0.085, 0]} rotation-x={Math.PI / 2} material={M.crema} geometry={VUELTA_GORRO} />
            <mesh position={[0.165, 0.405, 0]} material={M.oro} geometry={GEO.sphere} scale={0.042} />
          </group>
        </group>
        {/* brazos con pivote en el hombro */}
        <group ref={brazoI} position={[-0.2, 0.48, 0]}>
          <mesh position={[0, -0.12, 0]} material={mColor} geometry={GEO.capsule} scale={[0.05, 0.12, 0.05]} />
          <mesh position={[0, -0.28, 0]} material={M.piel} geometry={GEO.sphere} scale={0.06} />
        </group>
        <group ref={brazoD} position={[0.2, 0.48, 0]}>
          <mesh position={[0, -0.12, 0]} material={mColor} geometry={GEO.capsule} scale={[0.05, 0.12, 0.05]} />
          <mesh position={[0, -0.28, 0]} material={M.piel} geometry={GEO.sphere} scale={0.06} />
          {accion === 'martillar' && (
            <>
              {/* mango y cabeza del martillo, apuntan hacia delante */}
              <mesh position={[0, -0.28, 0.12]} rotation-x={Math.PI / 2} material={M.madera} geometry={GEO.cylinder} scale={[0.022, 0.14, 0.022]} />
              <mesh position={[0, -0.28, 0.26]} material={M.gris} geometry={GEO.box} scale={[0.16, 0.08, 0.08]} />
            </>
          )}
        </group>
      </group>
    </group>
  );
}

// ---------- Pino ----------

const COLORES_LUCES = ['#ff4d4d', '#ffd34d', '#4dd2ff', '#8dff6b'];
/** niveles del árbol: centro, radio, alto */
const NIVELES = [
  { y: 0.85, r: 0.8, h: 0.9 },
  { y: 1.35, r: 0.65, h: 0.8 },
  { y: 1.8, r: 0.5, h: 0.7 },
  { y: 2.2, r: 0.33, h: 0.6 },
];

/** Radio de la superficie del árbol a esa altura (manda el nivel de más arriba que la cubre). */
function radioEn(y: number): number {
  let r = 0.05;
  for (const n of NIVELES) {
    const base = n.y - n.h / 2;
    const top = n.y + n.h / 2;
    if (y >= base && y <= top) r = Math.max(r, (n.r * (top - y)) / n.h);
  }
  return r;
}

/** 28 luces en espiral, pegadas a la superficie de los conos. */
const BOMBILLAS = Array.from({ length: 28 }, (_, i) => {
  const f = i / 27;
  const a = i * 2.4;
  const y = 0.5 + f * 1.9;
  const r = radioEn(y) + 0.03;
  return {
    p: [Math.cos(a) * r, y, Math.sin(a) * r] as [number, number, number],
    c: COLORES_LUCES[i % 4]!,
  };
});

/** Pino de 2.6 m con estrella dorada; opcionalmente con luces que laten y nieve. */
export function Pino({ luces = false, nevado = false, ...rest }: { luces?: boolean; nevado?: boolean } & JSX.IntrinsicElements['group']) {
  const bombillas = useRef<(THREE.Mesh | null)[]>([]);

  useFrame((state) => {
    if (!luces) return;
    const t = state.clock.elapsedTime;
    // cada grupo de color late a su ritmo
    bombillas.current.forEach((m, i) => {
      if (m) m.scale.setScalar(0.055 * (1 + 0.3 * Math.sin(t * 3 + (i % 4) * 1.57)));
    });
  });

  return (
    <group {...rest}>
      <Sombra r={1} />
      <mesh position={[0, 0.2, 0]} material={M.maderaOscura} geometry={GEO.cylinder} scale={[0.12, 0.4, 0.12]} />
      {NIVELES.map((n, i) => (
        <group key={i} position={[0, n.y, 0]} rotation-y={i * 0.4}>
          <mesh material={i % 2 ? M.muerdago : M.pino} geometry={GEO.cone} scale={[n.r, n.h, n.r]} />
          {nevado && (
            // capa de nieve: cono del mismo corte, en la punta
            <mesh position={[0, n.h * 0.3, 0]} material={M.blanco} geometry={GEO.cone} scale={[n.r * 0.42, n.h * 0.4, n.r * 0.42]} />
          )}
        </group>
      ))}
      {luces &&
        BOMBILLAS.map((b, i) => (
          <mesh
            key={i}
            ref={(m) => {
              bombillas.current[i] = m;
            }}
            position={b.p}
            material={glow(b.c, EMISSION.bulbBase)}
            geometry={GEO.sphereLow}
            scale={0.055}
          />
        ))}
      <mesh position={[0, 2.62, 0]} material={glow(PALETTE.oro, EMISSION.star)} geometry={STAR_GEO} scale={0.18} />
    </group>
  );
}

// ---------- Casa ----------

/** Prisma de un polígono (XY) extruido en Z y centrado en z. */
function prisma(puntos: [number, number][], profundidad: number): THREE.ExtrudeGeometry {
  const forma = new THREE.Shape();
  puntos.forEach(([x, y], i) => (i === 0 ? forma.moveTo(x, y) : forma.lineTo(x, y)));
  forma.closePath();
  const g = new THREE.ExtrudeGeometry(forma, { depth: profundidad, bevelEnabled: false });
  g.translate(0, 0, -profundidad / 2);
  return g;
}

/** Ventana con luz cálida: el brillo crece según `luz` (0 apagada, 1 encendida). */
function Ventana({ x, y, z, w, h, luz }: { x: number; y: number; z: number; w: number; h: number; luz: RefObject<number> | number }) {
  const brillo = useRef<THREE.Mesh>(null);
  const material = useMemo(() => glow('#ffd27a', 1.6), []);
  useFrame(() => {
    const m = brillo.current;
    if (!m) return;
    const v = clamp01(typeof luz === 'number' ? luz : (luz.current ?? 0));
    m.visible = v > 0;
    m.scale.set(w * 0.8, h * 0.8 * Math.max(v, 0.001), 1);
  });
  return (
    <group position={[x, y, z]}>
      <mesh geometry={GEO.plane} material={M.noche} scale={[w, h, 1]} />
      <mesh ref={brillo} position={[0, 0, 0.003]} geometry={GEO.plane} material={material} scale={[w * 0.8, h * 0.8, 1]} />
    </group>
  );
}

/** Casa con techo a dos aguas con nieve, puerta, dos ventanas y chimenea. Origen en el suelo. */
export function Casa({
  color,
  techo,
  luz,
  ancho = 1.2,
  alto = 1,
  ...rest
}: { color: string; techo: string; luz: RefObject<number> | number; ancho?: number; alto?: number } & JSX.IntrinsicElements['group']) {
  const mCuerpo = useMemo(() => toon(color), [color]);
  const mTecho = useMemo(() => toon(techo), [techo]);
  const H = alto * 0.6;
  const formas = useMemo(() => {
    const W = ancho * 1.2;
    const prof = ancho * 1.25;
    return {
      techo: prisma(
        [
          [-W / 2, 0],
          [W / 2, 0],
          [0, H],
        ],
        prof,
      ),
      nieve: prisma(
        [
          [(-W / 4) * 1.04, H * 0.5],
          [(W / 4) * 1.04, H * 0.5],
          [0, H * 1.02],
        ],
        prof * 1.02,
      ),
    };
  }, [ancho, H]);

  return (
    <group {...rest}>
      <Sombra r={ancho * 0.85} scale={[1.2, 1, 0.9]} />
      <mesh position={[0, alto / 2, 0]} material={mCuerpo} geometry={GEO.box} scale={[ancho, alto, ancho]} />
      <mesh position={[0, alto, 0]} material={mTecho} geometry={formas.techo} />
      <mesh position={[0, alto, 0]} material={M.blanco} geometry={formas.nieve} />
      {/* chimenea */}
      <mesh position={[ancho * 0.3, alto + H * 0.45, -ancho * 0.1]} material={M.rojoBaya} geometry={GEO.box} scale={[ancho * 0.14, H * 0.9, ancho * 0.14]} />
      {/* puerta */}
      <mesh position={[0, alto * 0.3, ancho * 0.5 + 0.005]} material={M.maderaOscura} geometry={GEO.box} scale={[ancho * 0.26, alto * 0.6, 0.02]} />
      {/* ventanas */}
      {[-1, 1].map((sx) => (
        <Ventana key={sx} x={sx * ancho * 0.28} y={alto * 0.62} z={ancho * 0.5 + 0.006} w={ancho * 0.2} h={alto * 0.22} luz={luz} />
      ))}
    </group>
  );
}

// ---------- Efectos ----------

const dummy = new THREE.Object3D();
const envolver = (v: number, n: number) => ((v % n) + n) % n;

/** Chispas doradas en forma de estrella que laten entre 0 y 1 y flotan dentro de una caja de `area` (x y z centradas, y desde el suelo). */
export function Destellos({
  cantidad,
  area,
  color = PALETTE.oro,
  tam = 0.035,
  reduced,
  ...rest
}: {
  cantidad: number;
  area: [number, number, number];
  color?: string;
  tam?: number;
  reduced: boolean;
} & JSX.IntrinsicElements['group']) {
  const reloj = useReloj(reduced);
  const malla = useRef<THREE.InstancedMesh>(null);
  const [ax, ay, az] = area;
  const datos = useMemo(() => {
    const rng = rngFor(40 + cantidad);
    return Array.from({ length: cantidad }, () => ({
      x: (rng() - 0.5) * ax,
      y: rng() * ay,
      z: (rng() - 0.5) * az,
      fase: rng() * Math.PI * 2,
    }));
  }, [cantidad, ax, ay, az]);
  const material = useMemo(() => glow(color, EMISSION.sparkle), [color]);

  useFrame(() => {
    const m = malla.current;
    if (!m) return;
    const t = reloj();
    datos.forEach((d, i) => {
      // late entre 0 (apagada) y 1
      const k = reduced ? 1 : 0.5 + 0.5 * Math.sin(t * 4 + d.fase);
      dummy.position.set(d.x, d.y + (reduced ? 0 : Math.sin(t * 1.3 + d.fase) * 0.06), d.z);
      dummy.rotation.set(0, 0, d.fase + (reduced ? 0 : t * 0.5));
      dummy.scale.setScalar(tam * k);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <group {...rest}>
      <instancedMesh ref={malla} args={[STAR_GEO, material, cantidad]} frustumCulled={false} />
    </group>
  );
}

const MAT_COPO = new THREE.MeshBasicMaterial({ color: '#ffffff' });

/** Copos blancos que caen dentro de una caja de 16x8x8 centrada en x=0, y=4, z=0. */
export function Nieve({ cantidad = 220, viento = 0, reduced }: { cantidad?: number; viento?: number; reduced: boolean }) {
  const reloj = useReloj(reduced, 0);
  const malla = useRef<THREE.InstancedMesh>(null);
  const datos = useMemo(() => {
    const rng = rngFor(60 + cantidad);
    return Array.from({ length: cantidad }, () => ({
      x: (rng() - 0.5) * 16,
      y: rng() * 8,
      z: (rng() - 0.5) * 8,
      velocidad: 0.5 + rng() * 0.6,
      fase: rng() * Math.PI * 2,
      escala: 0.02 + rng() * 0.03,
    }));
  }, [cantidad]);

  useFrame(() => {
    const m = malla.current;
    if (!m) return;
    const t = reloj();
    const amp = reduced ? 0 : 1;
    datos.forEach((d, i) => {
      const y = envolver(d.y - t * d.velocidad, 8);
      const x = envolver(d.x + viento * t * 0.5 + Math.sin(t * 0.6 + d.fase) * 0.2 * amp + 8, 16) - 8;
      const z = d.z + Math.sin(t * 0.5 + d.fase) * 0.15 * amp;
      dummy.position.set(x, y, z);
      dummy.scale.setScalar(d.escala);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });

  return <instancedMesh ref={malla} args={[GEO.sphereLow, MAT_COPO, cantidad]} frustumCulled={false} />;
}
