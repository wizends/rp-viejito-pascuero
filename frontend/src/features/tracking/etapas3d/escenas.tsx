/* eslint-disable react-refresh/only-export-components -- el catálogo ESCENAS vive junto a las escenas a propósito */
import { useMemo, useRef } from 'react';
import { useFrame, type GroupProps } from '@react-three/fiber';
import * as THREE from 'three';
import type { StopIcon } from '@/lib/types';
import { GEO, PALETTE, STAR_GEO, clamp01, easeOutBack, glow, qbezier, smooth, toon } from '@/components/scene/kit';
import { Casa, Destellos, Duende, Nieve, Pino, Regalo, Reno, Trineo, Viejito, useReloj, type BrazosViejito } from './piezas';

/**
 * Escenas 3D de cada etapa del viaje del regalo. Todo se anima desde `reloj()`
 * (segundos) escribiendo en refs dentro de useFrame: nada de setState por cuadro.
 * Con movimiento reducido `reloj` devuelve un valor fijo (`quieto`) y la escena
 * queda en una pose completa.
 */

type V3 = [number, number, number];

// ---------- utilidades ----------

/** Interpolación por tramos con suavizado: pts = [[fase, valor], ...] en orden. */
function curva(x: number, pts: [number, number][]): number {
  const primero = pts[0]!;
  if (x <= primero[0]) return primero[1];
  for (let i = 1; i < pts.length; i++) {
    const [x1, y1] = pts[i]!;
    if (x <= x1) {
      const [x0, y0] = pts[i - 1]!;
      return y0 + (y1 - y0) * smooth((x - x0) / (x1 - x0));
    }
  }
  return pts[pts.length - 1]![1];
}

/** Envuelve x dentro de [-L/2, L/2): para bucles que cruzan la escena. */
const envuelve = (x: number, L: number) => ((((x + L / 2) % L) + L) % L) - L / 2;

/** Pseudoaleatorio determinista en [0,1): varía picos y estelas sin azar por cuadro. */
function rnd(n: number): number {
  const f = Math.sin(n * 12.9898) * 43758.5453;
  return f - Math.floor(f);
}

// Vectores de trabajo reutilizados (no se crean objetos por cuadro).
const _a = new THREE.Vector3();
const _c = new THREE.Vector3();
const _b = new THREE.Vector3();
const _o = new THREE.Vector3();

// ---------- piezas compartidas ----------

/** Tubo curvo (riendas, cuerdas de la guirnalda). La geometría se crea una vez por puntos. */
function Tubo({ puntos, radio = 0.03, color = PALETTE.canela }: { puntos: V3[]; radio?: number; color?: string }) {
  const geo = useMemo(
    () =>
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3(puntos.map(([x, y, z]) => new THREE.Vector3(x, y, z))),
        16,
        radio,
        6,
        false,
      ),
    [puntos, radio],
  );
  return <mesh geometry={geo} material={toon(color)} />;
}

/** Riendas: desde la proa del trineo hasta el collar de cada reno (arco suave hacia abajo). */
function Riendas({ proa, collares }: { proa: V3; collares: V3[] }) {
  const curvas = useMemo(
    () =>
      collares.map(
        (c): V3[] => [proa, [(proa[0] + c[0]) / 2, (proa[1] + c[1]) / 2 - 0.15, (proa[2] + c[2]) / 2], c],
      ),
    [proa, collares],
  );
  return (
    <>
      {curvas.map((pts, i) => (
        <Tubo key={i} puntos={pts} radio={0.028} />
      ))}
    </>
  );
}

/** Suelo de nieve: disco grande (tope en y=0) y lomas al fondo. */
const LOMAS: [V3, V3][] = [
  [[-4.6, 0, -5.8], [3, 1.4, 2]],
  [[-0.4, 0, -6.9], [4, 1.8, 2.4]],
  [[3.8, 0, -5.4], [3.2, 1.3, 2]],
  [[7.4, 0, -7.6], [4, 1.6, 2.4]],
];

function Suelo({ color = '#fbf6ec' }: { color?: string }) {
  return (
    <>
      <mesh geometry={GEO.cylinder} material={toon(color)} position={[0, -0.1, -1]} scale={[16, 0.2, 9]} />
      {LOMAS.map(([pos, sc], i) => (
        <mesh key={i} geometry={GEO.sphere} material={toon(color)} position={pos} scale={sc} />
      ))}
    </>
  );
}

// ---------- taller (fondo de carta, taller, lupa y regalo) ----------

/** Alfombra redonda con 48 segmentos (geometría propia, creada una vez). */
const ALFOMBRA_GEO = new THREE.CylinderGeometry(1, 1, 1, 48);
const GUIRNALDA_COLORES = ['#ff3b2f', '#3fd17a', '#ffd27a', '#8fd8ff'];
/** Guirnalda dentro del cuadro: punto más bajo y≈2.75, extremos y≈3.1. */
const GUIRNALDA: V3[] = Array.from({ length: 18 }, (_, i): V3 => {
  const u = i / 17;
  return [-4.6 + 9.2 * u, 3.1 - 1.4 * u * (1 - u), -2.6];
});
const RAYAS = Array.from({ length: 12 }, (_, i) => -5.5 + i * 1.0);
const LISTONES = Array.from({ length: 6 }, (_, i) => -5.5 + i * 2.2);
const TABLONES = Array.from({ length: 8 }, (_, i) => -11 + i * 2);

/**
 * Taller: pared crema con rayas y zócalo de pino, piso de tablones, ventana con noche
 * azul, luna y nieve, cortinas, guirnalda, corona y alfombra. `repisa` y `estufa`
 * permiten esconder lo que tape la acción de cada escena.
 */
function Taller({
  reduced,
  repisa = true,
  estufa = true,
  corona = true,
}: {
  reduced: boolean;
  repisa?: boolean;
  estufa?: boolean;
  corona?: boolean;
}) {
  return (
    <>
      {/* piso de madera con tablones */}
      <mesh geometry={GEO.box} material={toon('#b98252')} position={[0, -0.1, -4]} scale={[14, 0.2, 16]} />
      {TABLONES.map((z) => (
        <mesh key={z} geometry={GEO.box} material={toon('#8f5f3a')} position={[0, 0.004, z]} scale={[14, 0.012, 0.05]} />
      ))}

      {/* pared con papel de rayas, zócalo y viga */}
      <mesh geometry={GEO.box} material={toon('#f0dfc0')} position={[0, 3, -3]} scale={[12, 6, 0.2]} />
      {RAYAS.map((x) => (
        <mesh key={x} geometry={GEO.box} material={toon('#e6d0a8')} position={[x, 3, -2.89]} scale={[0.1, 6, 0.02]} />
      ))}
      <mesh geometry={GEO.box} material={toon('#23472c')} position={[0, 0.45, -2.88]} scale={[12, 0.9, 0.12]} />
      {LISTONES.map((x) => (
        <mesh key={x} geometry={GEO.box} material={toon('#1b3a23')} position={[x, 0.45, -2.82]} scale={[0.05, 0.9, 0.03]} />
      ))}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0, 5.7, -2.8]} scale={[12, 0.35, 0.35]} />

      {/* ventana grande con noche azul, luna y nieve */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.4, 3, -2.82]} scale={[2.6, 2.6, 0.05]} />
      <mesh geometry={GEO.box} material={toon('#1d2f5c')} position={[-3.4, 3, -2.76]} scale={[2.2, 2.2, 0.04]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.4, 3, -2.72]} scale={[2.2, 0.1, 0.05]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.4, 3, -2.72]} scale={[0.1, 2.2, 0.05]} />
      <mesh geometry={GEO.sphere} material={glow('#fff1c4', 1.6)} position={[-3.9, 3.7, -2.7]} scale={0.3} />
      <Destellos cantidad={16} area={[1.05, 1.05, 0.04]} position={[-3.4, 3, -2.68]} color="#ffffff" tam={0.03} reduced={reduced} />
      <mesh geometry={GEO.box} material={toon('#fffaf0')} position={[-3.4, 1.65, -2.6]} scale={[2.8, 0.14, 0.45]} />
      {/* cortinas rojas */}
      <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[-4.95, 3, -2.6]} scale={[0.4, 2.6, 0.1]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[-1.85, 3, -2.6]} scale={[0.4, 2.6, 0.1]} />

      {/* repisa con juguetes y regalos */}
      {repisa && (
        <>
          <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[3.6, 2.2, -2.5]} scale={[2.4, 0.14, 0.8]} />
          {JUGUETES.map((J, i) => (
            <group key={i} position={[2.6 + i * 0.4, 2.27, -2.6]}>
              <J />
            </group>
          ))}
          {[2.9, 3.7, 4.5].map((x) => (
            <Regalo key={x} size={[0.28, 0.28, 0.28]} caja={PALETTE.oroSuave} cinta={PALETTE.rojo} position={[x, 2.27, -2.1]} />
          ))}
        </>
      )}

      {/* estufa chica con fuego en la esquina */}
      {estufa && (
        <>
          <mesh geometry={GEO.box} material={toon('#3a2e2a')} position={[4.7, 0.5, -2.3]} scale={[1.1, 1.0, 0.9]} />
          <mesh geometry={GEO.cone} material={glow('#ff9a3c', 2.6)} position={[4.7, 0.55, -1.8]} scale={[0.22, 0.3, 0.22]} />
          <mesh geometry={GEO.cone} material={glow('#ffd76a', 2.6)} position={[4.7, 0.45, -1.8]} scale={[0.12, 0.2, 0.12]} />
        </>
      )}

      {/* corona verde con lazo rojo (bajada, sobre la guirnalda) */}
      {corona && (
        <>
          <mesh geometry={GEO.torus} material={toon(PALETTE.muerdago)} position={[1.1, 3.35, -2.7]} scale={0.36} />
          <mesh geometry={GEO.sphere} material={toon(PALETTE.rojo)} position={[1.02, 2.98, -2.6]} scale={0.08} />
          <mesh geometry={GEO.sphere} material={toon(PALETTE.rojo)} position={[1.18, 2.98, -2.6]} scale={0.08} />
        </>
      )}

      {/* pino con luces en el fondo izquierdo */}
      <Pino luces scale={0.7} position={[-5.3, 0, -2.6]} />

      {/* guirnalda de 4 colores */}
      <Tubo puntos={GUIRNALDA} radio={0.02} color={PALETTE.maderaOscura} />
      {GUIRNALDA.map((p, i) => (
        <mesh key={i} geometry={GEO.sphere} material={glow(GUIRNALDA_COLORES[i % 4]!, 3)} position={p} scale={0.1} />
      ))}

      {/* alfombra con borde crema */}
      <mesh geometry={ALFOMBRA_GEO} material={toon('#f5ead6')} position={[0, 0.008, 0.6]} scale={[2.32, 0.02, 2.32]} />
      <mesh geometry={ALFOMBRA_GEO} material={toon(PALETTE.rojo)} position={[0, 0.015, 0.6]} scale={[2.2, 0.03, 2.2]} />
    </>
  );
}

/** Saco de regalos (café-rojo), desbordado de regalos. Coordenadas locales. */
function Saco(p: GroupProps) {
  return (
    <group {...p}>
      <mesh geometry={GEO.sphere} material={toon('#7d3a2a')} scale={[0.5, 0.42, 0.38]} />
      <mesh geometry={GEO.torus} material={toon(PALETTE.rojoBaya)} position={[0, 0.3, 0]} rotation={[Math.PI / 2, 0, 0]} scale={0.42} />
      <Regalo sinSombra size={[0.26, 0.3, 0.26]} caja={PALETTE.oro} cinta={PALETTE.rojo} position={[-0.3, 0.2, 0.1]} />
      <Regalo sinSombra size={[0.22, 0.26, 0.22]} caja={PALETTE.pino} cinta={PALETTE.oro} position={[-0.02, 0.25, -0.12]} />
      <Regalo sinSombra size={[0.24, 0.22, 0.24]} caja={PALETTE.rojo} cinta={PALETTE.oro} position={[0.2, 0.18, 0.12]} />
      <Regalo sinSombra size={[0.2, 0.28, 0.2]} caja={PALETTE.canela} cinta={PALETTE.hielo} position={[0.28, 0.22, -0.08]} />
      <Regalo sinSombra size={[0.22, 0.24, 0.22]} caja={PALETTE.oroSuave} cinta={PALETTE.rojo} position={[-0.15, 0.42, 0.02]} />
      <Regalo sinSombra size={[0.2, 0.22, 0.2]} caja={PALETTE.muerdago} cinta={PALETTE.oro} position={[0.08, 0.46, 0.1]} />
    </group>
  );
}

/** Solapa triangular del sobre (geometría plana, creada una vez). */
const SOLAPA = (() => {
  const s = new THREE.Shape();
  s.moveTo(-0.45, 0.3);
  s.lineTo(0.45, 0.3);
  s.lineTo(0, -0.02);
  s.closePath();
  return new THREE.ShapeGeometry(s);
})();

/** Sobre de carta: caja crema delgada, solapa y sello rojo. */
function Sobre(p: GroupProps) {
  return (
    <group {...p}>
      <mesh geometry={GEO.box} material={toon(PALETTE.crema)} scale={[0.9, 0.6, 0.03]} />
      <mesh geometry={SOLAPA} material={toon('#e6d2a8')} position={[0, 0, 0.02]} />
      <mesh
        geometry={GEO.cylinder}
        material={toon(PALETTE.rojo)}
        position={[0.12, -0.05, 0.03]}
        rotation={[Math.PI / 2, 0, 0]}
        scale={[0.09, 0.02, 0.09]}
      />
    </group>
  );
}

/** Corazón de 2 esferas y un cono invertido (geometrías compartidas). */
function Corazon(p: GroupProps) {
  return (
    <group {...p}>
      <mesh geometry={GEO.sphere} material={toon(PALETTE.rojo)} position={[-0.07, 0.05, 0]} scale={0.09} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.rojo)} position={[0.07, 0.05, 0]} scale={0.09} />
      <mesh geometry={GEO.cone} material={toon(PALETTE.rojo)} position={[0, -0.07, 0]} rotation={[0, 0, Math.PI]} scale={[0.14, 0.16, 0.14]} />
    </group>
  );
}

/** Humo o nieve: esferas blancas que salen de `origen`, crecen y se desvanecen por escala. */
function Humo({
  reloj,
  origen,
  dir,
  n = 3,
  tam = 0.2,
  periodo = 1.6,
  color = '#ffffff',
  opacidad = 1,
}: {
  reloj: () => number;
  origen: V3;
  dir: V3;
  n?: number;
  tam?: number;
  periodo?: number;
  color?: string;
  opacidad?: number;
}) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  const mat = useMemo(
    () => new THREE.MeshBasicMaterial({ color, transparent: opacidad < 1, opacity: opacidad, depthWrite: opacidad >= 1 }),
    [color, opacidad],
  );
  useFrame(() => {
    const t = reloj();
    for (let i = 0; i < n; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const u = (t / periodo + i / n) % 1;
      m.position.set(origen[0] + dir[0] * u, origen[1] + dir[1] * u, origen[2] + dir[2] * u);
      m.scale.setScalar(Math.max(0.0001, Math.sin(Math.PI * u) * tam * (0.6 + 0.6 * u)));
    }
  });
  return (
    <>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} ref={(el) => { refs.current[i] = el; }} geometry={GEO.sphere} material={mat} />
      ))}
    </>
  );
}

/**
 * Estela de polvo dorado: 40 esferas glow instanciadas, alternando oro y blanco.
 * Nacen en la popa; se dispersan en y con amplitud creciente hacia atrás (0→0.35).
 */
const N_ESTELA = 40;
function Estela({ reloj }: { reloj: () => number }) {
  const oro = useRef<THREE.InstancedMesh>(null);
  const blanca = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  useFrame(() => {
    const t = reloj();
    for (let i = 0; i < N_ESTELA; i++) {
      const m = i % 2 ? blanca.current : oro.current;
      if (!m) continue;
      const u = (t * 0.8 + i / N_ESTELA) % 1;
      dummy.position.set(-0.95 - u * 4.2, 0.25 + (rnd(i) * 2 - 1) * 0.35 * u, (rnd(i + 7) - 0.5) * 0.5 * u);
      dummy.scale.setScalar(0.03 + 0.12 * (1 - u));
      dummy.updateMatrix();
      m.setMatrixAt(Math.floor(i / 2), dummy.matrix);
    }
    if (oro.current) oro.current.instanceMatrix.needsUpdate = true;
    if (blanca.current) blanca.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <>
      <instancedMesh ref={oro} args={[GEO.sphere, glow('#ffd76a', 2), N_ESTELA / 2]} />
      <instancedMesh ref={blanca} args={[GEO.sphere, glow('#ffffff', 2), N_ESTELA / 2]} />
    </>
  );
}

/** Equipo volador (trineo, Viejito sentado, renos y riendas) a escala `escala`. */
type RenoVuelo = { pos: V3; nariz?: boolean };
const PROA_VUELO: V3 = [1.1, 0.8, 0];

function EquipoVolador({
  renos,
  escala,
  reloj,
  reduced,
  saluda = false,
}: {
  renos: RenoVuelo[];
  escala: number;
  reloj: () => number;
  reduced: boolean;
  saluda?: boolean;
}) {
  const brazos = useRef<BrazosViejito>({ izq: 0, der: 0 });
  const collares = useMemo(() => renos.map((r): V3 => [r.pos[0] + 0.35, r.pos[1] + 1.1, r.pos[2]]), [renos]);
  useFrame(() => {
    if (saluda) brazos.current.der = -2.7 + 0.25 * Math.sin(reloj() * 5);
  });
  return (
    <group scale={escala}>
      <Trineo volando>
        <Saco position={[-0.65, 1.0, 0]} />
        <Viejito reduced={reduced} brazos={brazos} sentado position={[0.1, 0.55, 0]} />
      </Trineo>
      {renos.map((r, i) => (
        <Reno key={i} seed={i + 1} narizRoja={r.nariz} marcha="vuelo" reduced={reduced} position={r.pos} />
      ))}
      <Riendas proa={PROA_VUELO} collares={collares} />
    </group>
  );
}

// ---------- ESCENA 1: trineo ----------

const Q_TRINEO = 2.4;
const PROA_TRINEO: V3 = [0.55, 0.9, -0.2];
const RENOS_TRINEO: V3[] = [
  [1.75, 0, 0.22],
  [1.75, 0, -0.62],
  [3.2, 0, 0.22],
  [3.2, 0, -0.62],
];
const COLLARES_TRINEO: V3[] = RENOS_TRINEO.map(([x, y, z]): V3 => [x + 0.35, y + 1.1, z]);
const PILA_TRINEO: { pos: V3; caja: string; cinta: string }[] = [
  { pos: [-3.75, 0, 0.9], caja: PALETTE.rojo, cinta: PALETTE.oro },
  { pos: [-3.3, 0, 0.9], caja: PALETTE.pino, cinta: PALETTE.rojo },
  { pos: [-2.85, 0, 0.9], caja: PALETTE.oro, cinta: PALETTE.rojo },
  { pos: [-3.5, 0.45, 0.9], caja: PALETTE.canela, cinta: PALETTE.oroSuave },
  { pos: [-3.05, 0.45, 0.9], caja: PALETTE.rojo, cinta: PALETTE.oro },
  { pos: [-3.3, 0.9, 0.9], caja: PALETTE.pino, cinta: PALETTE.oro },
];
/** Huellas en la nieve a lo largo del camino del Viejito (esferas aplastadas). */
const HUELLAS: V3[] = Array.from({ length: 8 }, (_, i): V3 => [-2.6 + i * 0.2, 0.004, 1.0 + (i % 2 ? 0.12 : -0.12)]);
/** Las 3 combinaciones de color del regalo que carga el Viejito (ciclo a ciclo). */
const COLORES_CARGA = [
  { caja: PALETTE.rojo, cinta: PALETTE.oro },
  { caja: PALETTE.pino, cinta: PALETTE.oroSuave },
  { caja: PALETTE.oro, cinta: PALETTE.rojo },
];
/** Alero de la casa: luces de colores. */
const LUCES_ALERO: { x: number; color: string }[] = [
  { x: -4.2 - 0.9, color: '#ff5a4a' },
  { x: -4.2 - 0.54, color: '#ffd27a' },
  { x: -4.2 - 0.18, color: '#6fd98a' },
  { x: -4.2 + 0.18, color: '#8fd8ff' },
  { x: -4.2 + 0.54, color: '#ff5a4a' },
  { x: -4.2 + 0.9, color: '#ffd27a' },
];

function EscTrineo({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_TRINEO);
  const trineo = useRef<THREE.Group>(null);
  const viejito = useRef<THREE.Group>(null);
  const carga = useRef<THREE.Group>(null);
  const variantes = useRef<(THREE.Group | null)[]>([]);
  const chispas = useRef<THREE.Group>(null);
  const brazos = useRef<BrazosViejito>({ izq: 0, der: 0 });
  const paso = useRef(0);

  useFrame(() => {
    const s = t();
    // ciclo de 7 s: fase p en 0..1
    const p = (s % 7) / 7;
    const vx = curva(p, [[0, -2.75], [0.12, -2.75], [0.4, -1.5], [0.7, -1.5], [1, -2.75]]);
    const ry = curva(p, [[0, -1.2], [0.12, -1.2], [0.2, 1.2], [0.7, 1.2], [0.78, -1.2], [1, -1.2]]);
    const vy = curva(p, [[0, 0], [0.04, -0.28], [0.1, -0.28], [0.14, 0], [0.58, 0], [0.64, 0.1], [0.7, 0], [1, 0]]);
    const brazo = curva(p, [
      [0, -0.1], [0.08, -0.8], [0.12, -1.35], [0.4, -1.35], [0.46, -2.6],
      [0.58, -2.6], [0.66, -2.8], [0.72, -0.2], [1, 0],
    ]);
    brazos.current.izq = brazo;
    brazos.current.der = brazo;
    const caminando = (p >= 0.12 && p < 0.4) || p >= 0.7;
    paso.current = caminando ? s * 9 : 0;
    if (viejito.current) {
      viejito.current.position.set(vx, vy, 1.0);
      viejito.current.rotation.y = ry;
    }

    // regalo: lo toma de la pila, lo lleva en brazos y lo lanza al saco
    const idx = Math.floor(s / 7) % 3;
    variantes.current.forEach((g, k) => {
      if (g) g.visible = k === idx;
    });
    if (carga.current) {
      carga.current.visible = p >= 0.12 && p < 0.52;
      if (p < 0.4) {
        carga.current.position.set(vx + Math.sin(ry) * 0.45, 1.0 + vy, 1.0 + Math.cos(ry) * 0.45);
        carga.current.scale.setScalar(1);
      } else {
        const f = clamp01((p - 0.4) / 0.12);
        _a.set(-1.08, 1.0, 1.16);
        _c.set(-0.9, 2.7, 0.5);
        _b.set(-1.2, 1.05, -0.2);
        qbezier(_a, _c, _b, f, _o);
        carga.current.position.copy(_o);
        // se achica en el último 15 % del arco, al entrar al saco
        carga.current.scale.setScalar(Math.max(0.0001, 1 - smooth(clamp01((f - 0.85) / 0.15))));
      }
    }
    if (chispas.current) chispas.current.visible = p >= 0.52 && p < 0.74;

    // rebote del trineo al caer el regalo
    const k = clamp01((p - 0.52) / 0.18);
    const rebote = Math.sin(k * Math.PI * 3) * Math.exp(-4 * k);
    if (trineo.current) {
      trineo.current.position.set(-0.6, 0.07 * rebote, -0.2);
      trineo.current.scale.set(1, 1 - 0.04 * rebote, 1);
    }
  });

  return (
    <>
      <Suelo />
      <Nieve reduced={reduced} />
      <Pino nevado position={[-3.4, 0, -4.2]} />
      <Pino nevado position={[0.4, 0, -4.8]} />
      <Pino nevado position={[3.8, 0, -4.1]} />
      <Casa color={PALETTE.madera} techo={PALETTE.rojo} luz={1} ancho={2.0} alto={1.8} position={[-4.2, 0, -3.2]} />
      {LUCES_ALERO.map((l, i) => (
        <mesh key={i} geometry={GEO.sphere} material={glow(l.color, 3)} position={[l.x, 1.85, -2.9]} scale={0.07} />
      ))}

      {HUELLAS.map((p, i) => (
        <mesh key={i} geometry={GEO.sphere} material={toon('#d6cfbd')} position={p} scale={[0.18, 0.01, 0.12]} />
      ))}

      <group ref={trineo} position={[-0.6, 0, -0.2]}>
        <Trineo>
          <Saco position={[-0.65, 1.0, 0]} />
        </Trineo>
      </group>
      <Riendas proa={PROA_TRINEO} collares={COLLARES_TRINEO} />

      {RENOS_TRINEO.map((pos, i) => (
        <Reno
          key={i}
          seed={i + 1}
          narizRoja={i === 2}
          marcha="quieto"
          reduced={reduced}
          position={pos}
        />
      ))}

      {PILA_TRINEO.map((g, i) => (
        <Regalo key={i} size={[0.45, 0.45, 0.45]} caja={g.caja} cinta={g.cinta} position={g.pos} />
      ))}

      <group ref={viejito}>
        <Viejito reduced={reduced} brazos={brazos} paso={paso} />
      </group>

      <group ref={carga}>
        {COLORES_CARGA.map((c, k) => (
          <group key={k} ref={(el) => { variantes.current[k] = el; }}>
            <Regalo sinSombra size={[0.5, 0.45, 0.5]} caja={c.caja} cinta={c.cinta} />
          </group>
        ))}
      </group>

      <group ref={chispas} position={[-1.2, 1.0, -0.2]}>
        <Destellos cantidad={24} area={[0.9, 0.5, 0.6]} color={PALETTE.oro} tam={0.05} reduced={reduced} />
      </group>

      <Duende seed={4} color={PALETTE.muerdago} gorro={PALETTE.rojo} accion="saludar" reduced={reduced} position={[0.15, 0.8, 0]} />
      <Duende seed={5} color={PALETTE.canela} gorro={PALETTE.pino} accion="quieto" reduced={reduced} position={[-4.3, 0, 0.1]} />
    </>
  );
}

// ---------- ESCENA 2: renos ----------

const Q_RENO = 2.0;

function EscReno({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_RENO);
  const izq = useRef<THREE.Group>(null);
  const der = useRef<THREE.Group>(null);
  const bandera = useRef<THREE.Group>(null);

  useFrame(() => {
    const s = t();
    const a = s * 2.2;
    // los renos de los costados estiran: suben y bajan desfasados
    if (izq.current) {
      izq.current.position.y = 0.1 * ((1 - Math.cos(a)) / 2);
      izq.current.rotation.z = 0.08 * Math.sin(a);
    }
    if (der.current) {
      der.current.position.y = 0.1 * ((1 - Math.cos(a + Math.PI)) / 2);
      der.current.rotation.z = -0.08 * Math.sin(a);
    }
    if (bandera.current) bandera.current.rotation.z = 0.1 * Math.sin(s * 3);
  });

  return (
    <>
      <Suelo />
      <Nieve reduced={reduced} />
      <Pino nevado position={[-4.6, 0, -3]} />
      <Pino nevado position={[4.6, 0, -3.4]} />
      <Pino nevado position={[-1.8, 0, -5.2]} />
      <Pino nevado position={[2.4, 0, -5.6]} />

      {/* nieve pisada bajo el reno que trota */}
      <mesh geometry={GEO.cylinder} material={toon('#e4dccb')} position={[0, 0.01, 0.2]} scale={[1.5, 0.02, 1.5]} />

      <Reno seed={11} narizRoja marcha="trote" reduced={reduced} position={[0, 0, 0.2]} scale={1.25} />
      <group ref={izq} position={[-2.4, 0, -0.4]}>
        <Reno seed={12} marcha="quieto" reduced={reduced} scale={1.25} />
      </group>
      <group ref={der} position={[2.4, 0, -0.4]}>
        <Reno seed={13} marcha="quieto" reduced={reduced} scale={1.25} />
      </group>

      {/* vaho: un tercio del tamaño, opacidad 0.5, naciendo 0.25 delante del hocico */}
      <Humo reloj={t} origen={[1.1, 1.85, 0.2]} dir={[0.35, 0.25, 0]} tam={0.07} opacidad={0.5} />
      <Humo reloj={t} origen={[-1.3, 1.85, -0.4]} dir={[0.35, 0.25, 0]} tam={0.07} opacidad={0.5} />
      <Humo reloj={t} origen={[3.5, 1.85, -0.4]} dir={[0.35, 0.25, 0]} tam={0.07} opacidad={0.5} />
      {/* polvo de nieve en las patas del que trota (a la mitad) */}
      <Humo reloj={t} origen={[-0.45, 0.05, 0.75]} dir={[-0.35, 0.2, 0.1]} n={2} tam={0.08} periodo={1.2} />
      <Humo reloj={t} origen={[0.45, 0.05, 0.75]} dir={[0.35, 0.2, 0.1]} n={2} tam={0.08} periodo={1.2} />

      {/* balde con avena */}
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.madera)} position={[1.5, 0.2, 1.3]} scale={[0.3, 0.4, 0.3]} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.oro)} position={[1.5, 0.42, 1.3]} scale={[0.3, 0.14, 0.3]} />

      {/* duende con bandera a cuadros */}
      <Duende seed={14} color={PALETTE.pino} gorro={PALETTE.rojo} accion="saludar" reduced={reduced} position={[-2.9, 0, 0.8]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.maderaOscura)} position={[-2.8, 1.3, 0.8]} scale={[0.04, 1.3, 0.04]} />
      <group ref={bandera} position={[-2.7, 1.9, 0.8]}>
        {Array.from({ length: 12 }, (_, i) => {
          const c = i % 4;
          const r = Math.floor(i / 4);
          return (
            <mesh
              key={i}
              geometry={GEO.box}
              material={toon((c + r) % 2 ? PALETTE.negro : '#ffffff')}
              position={[0.08 + c * 0.16, -0.08 - r * 0.16, 0]}
              scale={[0.15, 0.15, 0.02]}
            />
          );
        })}
      </group>
    </>
  );
}

// ---------- ESCENA 3: montaña ----------

const Q_MONTANA = 3;
type Capa = { z: number; base: number; v: number; color: string; n: number };
const CAPAS_MONTANA: Capa[] = [
  { z: -7, base: -1.2, v: 0.4, color: '#6d7fae', n: 12 },
  { z: -3.5, base: -2.4, v: 0.9, color: '#34436f', n: 12 },
];
/**
 * Cono de 6 lados para cerros y cordillera. La cumbre usa la MISMA geometría y rotación
 * (cero) y es 4 % más ancha que el cerro a esa altura: queda blanca entera, sin cebra.
 */
const MONTE = new THREE.ConeGeometry(1, 1, 6, 1);
/** Radio de la nieve respecto del cerro a 70 % de altura (0.3 del radio) + 4 %. */
const NIEVE = 0.3 * 1.04;
type Pico = { capa: Capa; x0: number; h: number; r: number };
const PICOS: Pico[] = CAPAS_MONTANA.flatMap((capa, li) =>
  Array.from({ length: capa.n }, (_, i): Pico => {
    const s = li * 100 + i;
    return { capa, x0: -12 + i * 2 + rnd(s) * 1.2, h: 2.6 + 2.6 * rnd(s + 1), r: 1.2 + 1.2 * rnd(s + 2) };
  }),
);

function Cordillera({ reloj }: { reloj: () => number }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const t = reloj();
    PICOS.forEach((p, i) => {
      const g = refs.current[i];
      if (g) g.position.x = envuelve(p.x0 - t * p.capa.v, 24);
    });
  });
  return (
    <>
      {PICOS.map((p, i) => (
        <group key={i} ref={(el) => { refs.current[i] = el; }} position={[0, 0, p.capa.z]}>
          <mesh geometry={MONTE} material={toon(p.capa.color)} position={[0, p.capa.base + p.h / 2, 0]} scale={[p.r, p.h, p.r]} />
          <mesh
            geometry={MONTE}
            material={toon('#ffffff')}
            position={[0, p.capa.base + p.h * 0.85, 0]}
            scale={[p.r * NIEVE, p.h * 0.3, p.r * NIEVE]}
          />
        </group>
      ))}
    </>
  );
}

const NUBES: { x0: number; y: number; z: number; v: number }[] = [
  { x0: -10, y: 0.6, z: -4.5, v: 0.5 },
  { x0: -2, y: 2.6, z: -5, v: 0.35 },
  { x0: 6, y: 4.5, z: -6, v: 0.45 },
  { x0: -6, y: -0.2, z: -2.5, v: 0.7 },
  { x0: 9, y: 3.6, z: -3, v: 0.6 },
];

/** Nube: racimo de esferas blancas que cruza la escena. */
function Nubes({ reloj }: { reloj: () => number }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const t = reloj();
    NUBES.forEach((n, i) => {
      const g = refs.current[i];
      if (g) g.position.x = envuelve(n.x0 + t * n.v, 26);
    });
  });
  return (
    <>
      {NUBES.map((n, i) => (
        <group key={i} ref={(el) => { refs.current[i] = el; }} position={[0, n.y, n.z]}>
          <mesh geometry={GEO.sphere} material={toon('#ffffff')} scale={[1.1, 0.6, 0.7]} />
          <mesh geometry={GEO.sphere} material={toon('#ffffff')} position={[0.9, 0.1, 0.1]} scale={[0.7, 0.5, 0.6]} />
          <mesh geometry={GEO.sphere} material={toon('#ffffff')} position={[-0.8, -0.05, -0.05]} scale={[0.6, 0.45, 0.55]} />
        </group>
      ))}
    </>
  );
}

const RENOS_VUELO: RenoVuelo[] = [
  { pos: [2.1, 0.35, 0.42], nariz: true },
  { pos: [2.1, 0.35, -0.42] },
  { pos: [3.4, 0.45, 0.42] },
  { pos: [3.4, 0.45, -0.42] },
];

function EscMontana({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_MONTANA);
  const vuelo = useRef<THREE.Group>(null);

  useFrame(() => {
    if (!vuelo.current) return;
    const s = t();
    // vaivén suave del equipo en el aire
    vuelo.current.position.y = 2.6 + 0.12 * Math.sin(s * 1.3);
    vuelo.current.rotation.z = 0.04 * Math.sin(s * 1.3 + 1);
  });

  return (
    <>
      <mesh geometry={GEO.sphere} material={glow('#fff1c4', 1.4)} position={[3.2, 5, -9]} scale={1.3} />
      <Destellos cantidad={60} area={[22, 8, 1]} position={[0, 2, -10]} reduced={reduced} />
      <Cordillera reloj={t} />
      <Nubes reloj={t} />
      <group ref={vuelo}>
        <EquipoVolador renos={RENOS_VUELO} escala={0.8} reloj={t} reduced={reduced} saluda />
        <Estela reloj={t} />
      </group>
    </>
  );
}

// ---------- ESCENA 4: ciudad ----------

const Q_CIUDAD = 4;
const CASAS = [
  { x: -4.6, z: -0.5, ancho: 1.5, alto: 1.5, color: PALETTE.rojo, techo: PALETTE.rojoBaya },
  { x: -1.6, z: -0.5, ancho: 1.3, alto: 2.1, color: '#e8b04a', techo: PALETTE.canela },
  { x: 1.5, z: -0.5, ancho: 1.6, alto: 1.7, color: PALETTE.pino, techo: '#f4f8ff' },
  { x: 4.5, z: -0.5, ancho: 1.2, alto: 2.3, color: PALETTE.canela, techo: PALETTE.rojo },
  { x: -3.2, z: -3, ancho: 1.4, alto: 1.9, color: PALETTE.hielo, techo: PALETTE.rojo },
  { x: 0, z: -3, ancho: 1.8, alto: 1.4, color: PALETTE.rojo, techo: '#f4f8ff' },
  { x: 3.2, z: -3, ancho: 1.3, alto: 2.0, color: '#e8b04a', techo: PALETTE.pino },
];
const RENOS_CIUDAD: RenoVuelo[] = [
  { pos: [2.1, 0.35, 0.42], nariz: true },
  { pos: [2.1, 0.35, -0.42] },
];
const CERROS: [number, number][] = [
  [-8, 3.4],
  [-4.5, 2.6],
  [-1, 3.8],
  [3, 2.8],
  [6.8, 3.6],
  [10, 2.6],
];
const FAROLES: V3[] = [
  [-2.3, 0, 1.6],
  [2.3, 0, 1.6],
];
/** Paracaídas: media cúpula roja y media blanca (geometrías creadas una vez). */
const DOMO_A = new THREE.SphereGeometry(0.42, 16, 8, 0, Math.PI, 0, Math.PI / 2);
const DOMO_B = new THREE.SphereGeometry(0.42, 16, 8, Math.PI, Math.PI, 0, Math.PI / 2);
/** Trineo cruzando el cielo: arco de y 2.9 a 3.5 (ciclo de 8 s). */
const altoTrineo = (k: number) => 2.9 + 0.6 * Math.sin(Math.PI * k);

function Cerros() {
  return (
    <>
      {CERROS.map(([x, h], i) => (
        <group key={i} position={[x, 0, -9]}>
          <mesh geometry={MONTE} material={toon('#5a6d9c')} position={[0, h / 2, 0]} scale={[3.6, h, 3.6]} />
          <mesh geometry={MONTE} material={toon('#f4f8ff')} position={[0, h * 0.85, 0]} scale={[3.6 * NIEVE, h * 0.3, 3.6 * NIEVE]} />
        </group>
      ))}
    </>
  );
}

/** Regalito con paracaídas: cae desde el trineo en el instante `t0` del ciclo de 8 s. */
function Paracaidas({ reloj, t0, colores }: { reloj: () => number; t0: number; colores: [string, string] }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const u = (reloj() % 8) - t0;
    g.visible = u >= 0 && u <= 4;
    if (!g.visible) return;
    const f = u / 4;
    const x0 = -7 + 14 * (t0 / 8);
    const y0 = altoTrineo(t0 / 8);
    g.position.set(x0 + 0.35 * Math.sin(u * 2.4), y0 - (y0 - 0.5) * smooth(f), 0.3);
    g.rotation.z = 0.25 * Math.sin(u * 2.4);
  });
  return (
    <group ref={ref}>
      <mesh geometry={DOMO_A} material={toon(colores[0])} position={[0, 0.6, 0]} />
      <mesh geometry={DOMO_B} material={toon(colores[1])} position={[0, 0.6, 0]} />
      <Regalo sinSombra size={[0.2, 0.2, 0.2]} caja={PALETTE.oro} cinta={PALETTE.rojo} position={[0, 0.1, 0]} />
    </group>
  );
}

function EscCiudad({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_CIUDAD);
  const equipo = useRef<THREE.Group>(null);
  const luces = useMemo(() => CASAS.map(() => ({ current: 0 })), []);

  useFrame(() => {
    const s = t();
    // ciclo de 8 s: el trineo cruza de x=-7 a x=7
    const k = (s % 8) / 8;
    const x = -7 + 14 * k;
    CASAS.forEach((c, i) => {
      // se prenden al pasar por encima y se apagan suave al reiniciar
      luces[i]!.current = clamp01(x - c.x) * (1 - smooth((k - 0.9) / 0.1));
    });
    if (equipo.current) equipo.current.position.set(x, altoTrineo(k), 0);
  });

  return (
    <>
      <Suelo />
      <Nieve reduced={reduced} />
      <Cerros />
      {CASAS.map((c, i) => (
        <Casa key={i} color={c.color} techo={c.techo} luz={luces[i]!} ancho={c.ancho} alto={c.alto} position={[c.x, 0, c.z]} />
      ))}
      {FAROLES.map((f, i) => (
        <group key={i} position={f}>
          <mesh geometry={GEO.cylinder} material={toon(PALETTE.negro)} position={[0, 0.7, 0]} scale={[0.025, 1.4, 0.025]} />
          <mesh geometry={GEO.sphere} material={glow('#ffd27a', 3)} position={[0, 1.45, 0]} scale={0.12} />
        </group>
      ))}
      <Pino luces position={[-5.6, 0, -1.6]} />
      <Pino luces position={[5.6, 0, -1.8]} />

      <group ref={equipo}>
        <EquipoVolador renos={RENOS_CIUDAD} escala={0.5} reloj={t} reduced={reduced} />
      </group>
      <Paracaidas reloj={t} t0={2.5} colores={[PALETTE.rojo, '#ffffff']} />
      <Paracaidas reloj={t} t0={3.8} colores={[PALETTE.oro, PALETTE.rojo]} />
      <Paracaidas reloj={t} t0={5.1} colores={['#ffffff', PALETTE.pino]} />
    </>
  );
}

// ---------- ESCENA 5: árbol ----------

const Q_ARBOL = 7;
const REGALOS_ARBOL: { pos: V3; size: V3; caja: string; cinta: string }[] = [
  { pos: [-1.7, 0, 0.5], size: [0.5, 0.45, 0.5], caja: PALETTE.rojo, cinta: PALETTE.oro },
  { pos: [-1.0, 0, 1.25], size: [0.45, 0.35, 0.45], caja: PALETTE.oroSuave, cinta: PALETTE.rojo },
  { pos: [0.1, 0, 1.35], size: [0.4, 0.5, 0.4], caja: PALETTE.pino, cinta: PALETTE.oro },
  { pos: [1.05, 0, 0.7], size: [0.5, 0.4, 0.5], caja: '#5b7fc4', cinta: PALETTE.oro },
  { pos: [1.55, 0, -0.25], size: [0.45, 0.45, 0.45], caja: PALETTE.rojo, cinta: PALETTE.hielo },
  { pos: [-0.2, 0, 0.25], size: [0.35, 0.3, 0.35], caja: PALETTE.canela, cinta: PALETTE.oroSuave },
  { pos: [-1.5, 0, -0.9], size: [0.5, 0.4, 0.5], caja: PALETTE.oro, cinta: PALETTE.rojo },
];
const BOTAS_X = [2.25, 2.9, 3.55];

/** Bota roja colgando de la repisa de la chimenea. */
function Bota({ x }: { x: number }) {
  return (
    <>
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.rojo)} position={[x, 1.3, -0.95]} scale={[0.1, 0.28, 0.1]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[x + 0.04, 1.13, -0.88]} scale={[0.16, 0.08, 0.22]} />
    </>
  );
}

function EscArbol({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_ARBOL);
  const regalos = useRef<(THREE.Group | null)[]>([]);
  const fuego = useRef<(THREE.Mesh | null)[]>([]);
  const brazos = useRef<BrazosViejito>({ izq: 0, der: -2.4 });

  useFrame(() => {
    const s = t();
    // cada regalo aparece con rebote, uno a uno, en un ciclo de 9 s
    const u = s % 9;
    REGALOS_ARBOL.forEach((_, i) => {
      const g = regalos.current[i];
      if (g) g.scale.setScalar(Math.max(0.0001, easeOutBack(clamp01((u - i * 1.0) / 0.6))));
    });
    // fuego que ondula
    fuego.current.forEach((m, i) => {
      if (!m) return;
      const f = 0.8 + 0.3 * Math.abs(Math.sin(s * 7 + i * 1.7));
      m.scale.set(0.14, 0.4 * f, 0.14);
      m.position.y = 0.2 * f;
    });
  });

  return (
    <>
      {/* pared crema con zócalo de madera y piso */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0, -0.1, -1]} scale={[14, 0.2, 10]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.crema)} position={[0, 3, -3]} scale={[14, 6, 0.2]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0, 0.25, -2.9]} scale={[14, 0.5, 0.1]} />

      {/* ventana con noche y nieve */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.8, 3.0, -2.82]} scale={[2.0, 2.0, 0.04]} />
      <mesh geometry={GEO.box} material={toon('#1c2b57')} position={[-3.8, 3.0, -2.78]} scale={[1.7, 1.7, 0.03]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.8, 3.0, -2.74]} scale={[1.7, 0.08, 0.05]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.8, 3.0, -2.74]} scale={[0.08, 1.7, 0.05]} />
      <Destellos cantidad={14} area={[0.75, 0.75, 0.02]} position={[-3.8, 3.0, -2.7]} reduced={reduced} />

      {/* chimenea a la derecha */}
      <mesh geometry={GEO.box} material={toon('#a04a33')} position={[2.9, 0.75, -1.6]} scale={[1.9, 1.5, 0.9]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.negro)} position={[2.9, 0.4, -1.12]} scale={[1.2, 0.7, 0.05]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[2.9, 1.55, -1.05]} scale={[2.1, 0.1, 0.35]} />
      {[0, 1, 2, 3, 4].map((i) => (
        <mesh
          key={i}
          ref={(el) => { fuego.current[i] = el; }}
          geometry={GEO.cone}
          material={glow(i % 2 ? '#ffd76a' : '#ff9a3c', 2.6)}
          position={[2.9 + (i - 2) * 0.17, 0.2, -1.08]}
          scale={[0.14, 0.4, 0.14]}
        />
      ))}
      {BOTAS_X.map((x) => (
        <Bota key={x} x={x} />
      ))}

      {/* árbol al centro */}
      <Pino luces scale={1.35} position={[-0.4, 0, -0.6]} />
      <Destellos cantidad={30} area={[2, 2.4, 1.2]} position={[-0.4, 2, -0.6]} reduced={reduced} />

      {REGALOS_ARBOL.map((g, i) => (
        <group key={i} ref={(el) => { regalos.current[i] = el; }} position={g.pos}>
          <Regalo size={g.size} caja={g.caja} cinta={g.cinta} />
        </group>
      ))}

      {/* Viejito asomando a la izquierda */}
      <Viejito reduced={reduced} brazos={brazos} position={[-2.7, 0, 0.4]} rotation={[0, 0.5, 0]} />
      <Saco position={[-3.6, 0.4, 0.5]} />

      {/* mesita con galletas y leche */}
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.maderaClara)} position={[-2.3, 0.85, -1.2]} scale={[0.5, 0.05, 0.5]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.maderaOscura)} position={[-2.3, 0.41, -1.2]} scale={[0.06, 0.82, 0.06]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.crema)} position={[-2.3, 0.89, -1.2]} scale={[0.2, 0.02, 0.2]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.canela)} position={[-2.37, 0.92, -1.25]} scale={[0.05, 0.03, 0.05]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.canela)} position={[-2.25, 0.92, -1.18]} scale={[0.05, 0.03, 0.05]} />
      <mesh geometry={GEO.cylinder} material={toon('#fffaf0')} position={[-2.0, 0.94, -1.0]} scale={[0.07, 0.12, 0.07]} />
    </>
  );
}

// ---------- ESCENA 6: carta ----------

const Q_CARTA = 1.7;
/** Boca del buzón (mundo): el sobre entra aquí. */
const BOCA: V3 = [0.3, 2.87, 0.5];
/** Sobres chicos que flotan detrás de los duendes (z ≤ -0.8, y ≥ 2). */
const MINI_SOBRES: V3[] = [
  [2.4, 2.4, -1.2],
  [3.2, 2.9, -1.6],
  [3.8, 2.2, -0.9],
  [-1.2, 2.5, -1.0],
  [0.9, 3.1, -1.4],
];

function EscCarta({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_CARTA);
  const sobre = useRef<THREE.Group>(null);
  const buzon = useRef<THREE.Group>(null);
  const bandera = useRef<THREE.Group>(null);
  const estrellas = useRef<(THREE.Mesh | null)[]>([]);
  const corazones = useRef<(THREE.Group | null)[]>([]);
  const mini = useRef<(THREE.Group | null)[]>([]);

  useFrame(() => {
    const s = t();
    // ciclo de 6 s: 3 s de vuelo del sobre y 3 s de reacción del buzón
    const u = s % 6;
    const k = clamp01(u / 3);
    const e = smooth(k);
    const a = k * Math.PI * 3;
    const r = (1 - k) * 0.7;
    if (sobre.current) {
      // el sobre (1.5 veces más grande) entra en espiral desde arriba a la izquierda
      sobre.current.visible = u < 3;
      // recorrido entre y≈1.6 y y≈2.9, z máximo 0.8 (lejos de la cámara)
      sobre.current.position.set(
        -2.4 + (BOCA[0] + 2.4) * e + Math.cos(a) * r,
        2.7 - 1.1 * Math.sin(Math.PI * e) + 0.17 * e + Math.sin(a) * r * 0.25,
        0.5 + 0.3 * (1 - k),
      );
      sobre.current.scale.setScalar(Math.max(0.0001, 1.05 * (1 - 0.7 * e)));
      sobre.current.rotation.z = 0.4 * Math.sin(s * 6);
    }
    // el buzón se infla y rebota al recibir la carta
    const n = clamp01((u - 3) / 1.6);
    const sq = Math.sin(n * Math.PI * 3) * Math.exp(-3.5 * n);
    if (buzon.current) buzon.current.scale.set(1 + 0.08 * sq, 1 + 0.12 * sq, 1 + 0.08 * sq);
    // la banderita sube y baja suave al final del ciclo
    if (bandera.current) {
      bandera.current.rotation.z = (Math.PI / 2) * smooth(clamp01((u - 3) / 0.6)) * (1 - smooth(clamp01((u - 5) / 1)));
    }
    // estrellas que salen del buzón hacia arriba
    estrellas.current.forEach((m, i) => {
      if (!m) return;
      const w = clamp01((u - 3.1 - i * 0.12) / 1.8);
      m.position.set(BOCA[0] + (i - 3.5) * 0.22 * w, 2.6 + 1.9 * w, 0.6);
      m.scale.setScalar(Math.max(0.0001, 0.2 * Math.sin(Math.PI * w)));
      m.rotation.z = w * 3;
    });
    // corazones rojos
    corazones.current.forEach((g, i) => {
      if (!g) return;
      const w = clamp01((u - 3.3 - i * 0.15) / 1.8);
      g.position.set(BOCA[0] + (i - 2.5) * 0.28 * w, 2.9 + 1.7 * w, 0.7);
      g.scale.setScalar(Math.max(0.0001, 1.1 * Math.sin(Math.PI * w)));
      g.rotation.z = 0.3 * Math.sin(w * 6 + i);
    });
    // sobres chicos flotando lento
    mini.current.forEach((g, i) => {
      const base = MINI_SOBRES[i];
      if (!g || !base) return;
      g.position.y = base[1] + 0.15 * Math.sin(s * 0.9 + i * 1.3);
      g.rotation.y = 0.5 * Math.sin(s * 0.6 + i);
    });
  });

  return (
    <>
      <Taller reduced={reduced} corona={false} />

      {/* buzón al centro sobre base de cajón con nieve */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0.3, 0.35, 0]} scale={[1.8, 0.7, 1.0]} />
      <mesh geometry={GEO.box} material={toon('#fffaf0')} position={[0.3, 0.76, 0]} scale={[1.9, 0.12, 1.1]} />
      <group ref={buzon} position={[0.3, 0.82, 0]}>
        {/* poste de madera que une el buzón con el cajón */}
        <mesh geometry={GEO.cylinder} material={toon(PALETTE.maderaOscura)} position={[0, 0.28, 0]} scale={[0.12, 0.6, 0.12]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 1.03, 0]} scale={[1.5, 0.9, 0.9]} />
        <mesh geometry={GEO.cylinder} material={toon(PALETTE.rojo)} position={[0, 1.48, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.45, 1.5, 0.45]} />
        <mesh geometry={GEO.box} material={toon('#2a1a12')} position={[0, 1.23, 0.47]} scale={[0.9, 0.12, 0.04]} />
        <mesh geometry={GEO.box} material={toon('#ffffff')} position={[0, 0.73, 0.47]} scale={[0.9, 0.22, 0.04]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0.8, 0.73, 0.5]} scale={[0.08, 0.9, 0.08]} />
        <group ref={bandera} position={[0.8, 1.18, 0.5]}>
          <mesh geometry={GEO.box} material={toon(PALETTE.oro)} position={[0.25, 0, 0]} scale={[0.5, 0.1, 0.06]} />
        </group>
      </group>

      <group ref={sobre} position={[-2.4, 3.2, 0.5]}>
        <Sobre />
        <Destellos cantidad={14} area={[0.6, 0.5, 0.4]} color={PALETTE.oro} tam={0.04} reduced={reduced} />
      </group>

      {Array.from({ length: 8 }, (_, i) => (
        <mesh key={i} ref={(el) => { estrellas.current[i] = el; }} geometry={STAR_GEO} material={glow('#ffd76a', 2.2)} />
      ))}
      {Array.from({ length: 6 }, (_, i) => (
        <group key={i} ref={(el) => { corazones.current[i] = el; }}>
          <Corazon />
        </group>
      ))}

      {/* canasto con cartas a la derecha */}
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.maderaClara)} position={[3.1, 0.2, 0.3]} scale={[0.5, 0.4, 0.5]} />
      {[0, 1, 2, 3].map((i) => (
        <mesh key={i} geometry={GEO.box} material={toon(PALETTE.crema)} position={[3.1, 0.45 + i * 0.03, 0.3]} rotation={[0, 0.15 * i, 0]} scale={[0.6, 0.02, 0.4]} />
      ))}
      {MINI_SOBRES.map((p, i) => (
        <group key={i} ref={(el) => { mini.current[i] = el; }} position={p} scale={0.35}>
          <Sobre />
        </group>
      ))}

      <Duende seed={21} color={PALETTE.pino} gorro={PALETTE.rojo} accion="saludar" reduced={reduced} position={[-2.1, 0, 0.8]} scale={1.55} />
      <Duende seed={22} color={PALETTE.canela} gorro={PALETTE.pino} accion="saludar" reduced={reduced} position={[2.1, 0, 0.8]} scale={1.55} />
    </>
  );
}

// ---------- ESCENA 7: taller ----------

const Q_TALLER = 2.5;
const PATAS_MESA: V3[] = [
  [-3.6, 0.36, 0],
  [3.6, 0.36, 0],
  [-3.6, 0.36, 1.2],
  [3.6, 0.36, 1.2],
];

/** Engranaje de oro que gira en la pared. */
function Engranaje({ reloj, dir, position, radio = 0.4 }: { reloj: () => number; dir: number; position: V3; radio?: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    if (ref.current) ref.current.rotation.z = dir * reloj() * 0.9;
  });
  return (
    <group ref={ref} position={position}>
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} rotation={[Math.PI / 2, 0, 0]} scale={[radio, 0.08, radio]} />
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2;
        return (
          <mesh
            key={i}
            geometry={GEO.box}
            material={toon(PALETTE.oro)}
            position={[Math.cos(a) * radio * 1.05, Math.sin(a) * radio * 1.05, 0.02]}
            rotation={[0, 0, a]}
            scale={[radio * 0.4, radio * 0.35, 0.1]}
          />
        );
      })}
    </group>
  );
}

/** Chispas de cada golpe del martillo: destellos glow que estallan y se apagan en 0.7 s. */
function Chispa({ reloj, position, desfase }: { reloj: () => number; position: V3; desfase: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const f = clamp01(1 - (((reloj() + desfase) % 0.7) / 0.7) * 4);
    g.scale.setScalar(Math.max(0.0001, f));
  });
  return (
    <group ref={ref} position={position}>
      <mesh geometry={GEO.sphere} material={glow('#ffd76a', 2.6)} position={[0, 0, 0]} scale={0.06} />
      <mesh geometry={GEO.sphere} material={glow('#ffd76a', 2.6)} position={[0.12, 0.08, 0.04]} scale={0.05} />
      <mesh geometry={GEO.sphere} material={glow('#ffd76a', 2.6)} position={[-0.1, 0.1, -0.05]} scale={0.04} />
    </group>
  );
}

/** Trencito de madera a medio armar: va y viene sobre los rieles echando humo (1.4 veces más grande). */
function Trencito({ reloj }: { reloj: () => number }) {
  const tren = useRef<THREE.Group>(null);
  const ruedas = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const s = reloj();
    const f = (s % 12) / 12;
    const x = -2.6 + 5.2 * (f < 0.5 ? smooth(f * 2) : smooth((1 - f) * 2));
    if (tren.current) {
      tren.current.position.x = x;
      tren.current.rotation.y = f < 0.5 ? 0 : Math.PI;
    }
    ruedas.current.forEach((g) => {
      if (g) g.rotation.z = x * 10;
    });
  });
  const posRuedas: V3[] = [
    [-0.3, 0.1, -0.27],
    [-0.3, 0.1, 0.27],
    [0.25, 0.1, -0.27],
    [0.25, 0.1, 0.27],
  ];
  return (
    <group ref={tren} position={[0, 0.82, 1.0]} scale={0.95}>
      <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 0.09, 0]} scale={[0.9, 0.14, 0.5]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.pino)} position={[-0.3, 0.31, 0]} scale={[0.36, 0.34, 0.44]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.rojo)} position={[0.1, 0.28, 0]} rotation={[0, 0, Math.PI / 2]} scale={[0.2, 0.42, 0.2]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.negro)} position={[0.36, 0.52, 0]} scale={[0.07, 0.16, 0.07]} />
      <Humo reloj={reloj} origen={[0.36, 0.62, 0]} dir={[0.1, 0.35, 0]} tam={0.09} periodo={1.4} />
      {posRuedas.map((p, i) => (
        <group key={i} ref={(el) => { ruedas.current[i] = el; }} position={p}>
          <mesh geometry={GEO.cylinder} material={toon(PALETTE.negro)} rotation={[Math.PI / 2, 0, 0]} scale={[0.1, 0.05, 0.1]} />
          <mesh geometry={GEO.box} material={toon(PALETTE.oro)} position={[0, 0, 0.03]} scale={[0.16, 0.025, 0.02]} />
        </group>
      ))}
    </group>
  );
}

/** Juguetes simples que pasan en bucle por la cinta transportadora. */
function PelotaJ() {
  return (
    <>
      <mesh geometry={GEO.sphere} material={toon(PALETTE.rojo)} position={[0, 0.14, 0]} scale={0.14} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.oro)} position={[0, 0.22, 0]} scale={0.075} />
    </>
  );
}
function OsitoJ() {
  return (
    <>
      <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0, 0.12, 0]} scale={[0.1, 0.12, 0.1]} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0, 0.28, 0]} scale={0.08} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[-0.06, 0.36, 0]} scale={0.03} />
      <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0.06, 0.36, 0]} scale={0.03} />
    </>
  );
}
function BloqueJ() {
  return <mesh geometry={GEO.box} material={toon(PALETTE.hielo)} position={[0, 0.11, 0]} scale={0.22} />;
}
function TrompoJ() {
  return (
    <>
      <mesh geometry={GEO.cone} material={toon(PALETTE.canela)} position={[0, 0.2, 0]} rotation={[Math.PI, 0, 0]} scale={[0.14, 0.22, 0.14]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} position={[0, 0.3, 0]} scale={[0.16, 0.04, 0.16]} />
    </>
  );
}
function RobotJ() {
  return (
    <>
      <mesh geometry={GEO.box} material={toon(PALETTE.hielo)} position={[0, 0.11, 0]} scale={[0.2, 0.22, 0.18]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.oro)} position={[0, 0.28, 0]} scale={0.12} />
    </>
  );
}
function RegaloJ() {
  return <Regalo size={[0.22, 0.2, 0.22]} caja={PALETTE.rojo} cinta={PALETTE.oro} />;
}
const JUGUETES = [PelotaJ, OsitoJ, BloqueJ, TrompoJ, RobotJ, RegaloJ];

function Juguetes({ reloj, y = 1.86, escala = 1 }: { reloj: () => number; y?: number; escala?: number }) {
  const refs = useRef<(THREE.Group | null)[]>([]);
  useFrame(() => {
    const s = reloj();
    refs.current.forEach((g, i) => {
      if (!g) return;
      g.position.x = envuelve(-3.4 + i * 1.13 + s * 0.45, 6.8);
      g.rotation.y = i === 3 ? s * 6 : 0;
    });
  });
  return (
    <>
      {JUGUETES.map((J, i) => (
        <group key={i} ref={(el) => { refs.current[i] = el; }} position={[0, y, -1.9]} scale={escala}>
          <J />
        </group>
      ))}
    </>
  );
}

function EscTaller({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_TALLER);
  return (
    <>
      <Taller reduced={reduced} repisa={false} />
      {/* mesa de trabajo larga, a y=0.75 */}
      <mesh geometry={GEO.box} material={toon(PALETTE.madera)} position={[0, 0.75, 0.6]} scale={[7.6, 0.14, 1.7]} />
      {PATAS_MESA.map((pos, i) => (
        <mesh key={i} geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={pos} scale={[0.14, 0.72, 0.14]} />
      ))}
      {/* rieles, a la altura del tren (z=0.7) */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0, 0.835, 0.74]} scale={[7.2, 0.03, 0.05]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[0, 0.835, 1.26]} scale={[7.2, 0.03, 0.05]} />
      <Trencito reloj={t} />

      {/* duendes martillando desde los cajones, del pecho hacia arriba */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-1.1, 0.175, -0.45]} scale={[0.9, 0.35, 0.7]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[1.1, 0.175, -0.45]} scale={[0.9, 0.35, 0.7]} />
      <Duende seed={31} color={PALETTE.muerdago} gorro={PALETTE.rojo} accion="martillar" reduced={reduced} position={[-1.1, 0.35, -0.45]} scale={1.55} />
      <Duende seed={32} color={PALETTE.canela} gorro={PALETTE.pino} accion="martillar" reduced={reduced} position={[1.1, 0.35, -0.45]} scale={1.55} />
      {/* piezas de madera frente a ellos */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaClara)} position={[-1.1, 0.87, 0.15]} scale={[0.5, 0.1, 0.25]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaClara)} position={[1.1, 0.87, 0.15]} scale={[0.5, 0.1, 0.25]} />
      <Chispa reloj={t} position={[-1.1, 1.0, 0.1]} desfase={0} />
      <Chispa reloj={t} position={[1.1, 1.0, 0.1]} desfase={0.35} />

      {/* cinta transportadora al fondo, a y≈2.15 */}
      <mesh geometry={GEO.box} material={toon(PALETTE.negro)} position={[0, 2.15, -1.9]} scale={[7.4, 0.12, 0.6]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[-3.5, 1.07, -1.9]} scale={[0.1, 2.15, 0.1]} />
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[3.5, 1.07, -1.9]} scale={[0.1, 2.15, 0.1]} />
      <Juguetes reloj={t} y={2.21} escala={1.8} />

      {/* engranajes de oro en la pared */}
      <Engranaje reloj={t} dir={1} position={[2.5, 3.9, -2.75]} radio={0.4} />
      <Engranaje reloj={t} dir={-1} position={[3.5, 3.0, -2.75]} radio={0.26} />
    </>
  );
}

// ---------- ESCENA 8: control de calidad (lupa) ----------

const Q_LUPA = 5.5;
const CHECKS_X = [1.95, 2.6, 3.25];

/** Visto bueno verde: disco crema con dos cápsulas en ángulo. */
function Check() {
  return (
    <>
      <mesh geometry={GEO.cylinder} material={toon('#fffaf0')} rotation={[Math.PI / 2, 0, 0]} scale={[0.22, 0.03, 0.22]} />
      <mesh geometry={GEO.capsule} material={toon('#b9f0a8')} position={[-0.07, -0.03, 0.04]} rotation={[0, 0, Math.PI / 4]} scale={[0.1, 0.09, 0.1]} />
      <mesh geometry={GEO.capsule} material={toon('#b9f0a8')} position={[0.05, 0.03, 0.04]} rotation={[0, 0, -Math.PI / 4]} scale={[0.1, 0.17, 0.1]} />
    </>
  );
}

function EscLupa({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_LUPA);
  const regalo = useRef<THREE.Group>(null);
  const lupa = useRef<THREE.Group>(null);
  const checks = useRef<(THREE.Group | null)[]>([]);
  const destellos = useRef<THREE.Group>(null);
  const lente = useMemo(
    () => new THREE.MeshToonMaterial({ color: '#bfe9ff', transparent: true, opacity: 0.25, depthWrite: false }),
    [],
  );
  const circulo = useMemo(() => new THREE.CircleGeometry(0.4, 32), []);

  useFrame(() => {
    const s = t();
    // ciclo de 7 s
    const u = s % 7;
    if (regalo.current) regalo.current.rotation.y = s * 0.4;
    if (lupa.current) {
      // la lupa recorre el regalo en lazo, delante
      const a = s * 0.9;
      lupa.current.position.set(0.8 * Math.cos(a), 1.5 + 0.35 * Math.sin(2 * a), 1.2);
    }
    // el tablero empieza vacío: los checks aparecen durante el ciclo, uno a uno
    checks.current.forEach((g, i) => {
      if (g) g.scale.setScalar(Math.max(0.0001, easeOutBack(clamp01((u - 1.2 - i * 1.5) / 0.5))));
    });
    if (destellos.current) destellos.current.visible = u >= 4.7 && u < 6.4;
  });

  return (
    <>
      <Taller reduced={reduced} repisa={false} />
      {/* pedestal dorado con escalón y el regalo grande */}
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} position={[0, 0.06, 0]} scale={[0.95, 0.12, 0.95]} />
      <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} position={[0, 0.25, 0]} scale={[0.7, 0.5, 0.7]} />
      <group ref={regalo} position={[0, 0.5, 0]}>
        <Regalo size={[1.3, 1.3, 1.3]} caja={PALETTE.rojo} cinta={PALETTE.oro} />
      </group>

      {/* lupa gigante con brillo diagonal en la lente */}
      <group ref={lupa} position={[0, 1.5, 1.2]}>
        <mesh geometry={GEO.torus} material={toon(PALETTE.oro)} scale={0.42} />
        <mesh geometry={circulo} material={lente} />
        <mesh geometry={GEO.box} material={glow('#ffffff', 1.5)} position={[-0.15, 0.15, 0.03]} rotation={[0, 0, Math.PI / 4]} scale={[0.55, 0.05, 0.02]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.madera)} position={[0.52, -0.52, 0]} rotation={[0, 0, Math.PI / 4]} scale={[0.1, 0.7, 0.1]} />
      </group>

      {/* tablero (vacío al empezar) con los vistos buenos */}
      <mesh geometry={GEO.box} material={toon(PALETTE.maderaOscura)} position={[2.6, 1.8, -2.86]} scale={[2.2, 2.0, 0.08]} />
      <mesh geometry={GEO.box} material={toon('#2e4a44')} position={[2.6, 1.8, -2.8]} scale={[2.0, 1.8, 0.06]} />
      {CHECKS_X.map((x, i) => (
        <group key={i} ref={(el) => { checks.current[i] = el; }} position={[x, 1.8, -2.74]}>
          <Check />
        </group>
      ))}
      <group ref={destellos} position={[3.25, 1.8, -2.6]}>
        <Destellos cantidad={22} area={[0.5, 0.5, 0.2]} color={PALETTE.oro} tam={0.05} reduced={reduced} />
      </group>

      {/* duendes: uno con lentes y otro anotando */}
      <group position={[2.1, 0, 0.6]} scale={1.55}>
        <Duende seed={41} color={PALETTE.pino} gorro={PALETTE.rojo} accion="quieto" reduced={reduced} />
        {/* gafas centradas sobre los ojos (locales al grupo escalado 1.55: ojos en y=0.74, x=±0.08) */}
        <mesh geometry={GEO.thinTorus} material={toon(PALETTE.oro)} position={[-0.08, 0.74, 0.225]} scale={0.055} />
        <mesh geometry={GEO.thinTorus} material={toon(PALETTE.oro)} position={[0.08, 0.74, 0.225]} scale={0.055} />
      </group>
      <group position={[-2.1, 0, 0.6]} scale={1.55}>
        <Duende seed={42} color={PALETTE.canela} gorro={PALETTE.muerdago} accion="quieto" reduced={reduced} />
        <mesh geometry={GEO.box} material={toon(PALETTE.maderaClara)} position={[0.25, 0.5, 0.25]} rotation={[-0.3, 0, 0]} scale={[0.25, 0.32, 0.03]} />
      </group>
    </>
  );
}

// ---------- ESCENA 9: regalo envuelto ----------

const Q_REGALO = 5;
/** Alto de las cintas doradas (cubre las paredes de la caja, que miden 0.7). */
const ALTO_CINTA = 0.83;
/** Largo de las cintas: 0.02 más que la tapa a cada lado, para no coincidir con su cara. */
const LARGO_CINTA = 1.4;

function EscRegalo({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_REGALO);
  const caja = useRef<THREE.Group>(null);
  const tapa = useRef<THREE.Mesh>(null);
  const cintaA = useRef<THREE.Mesh>(null);
  const cintaB = useRef<THREE.Mesh>(null);
  const mono = useRef<THREE.Group>(null);
  const brillos = useRef<THREE.Group>(null);
  const carreteI = useRef<THREE.Group>(null);
  const carreteD = useRef<THREE.Group>(null);

  useFrame(() => {
    const s = t();
    // ciclo de 7 s
    const u = s % 7;
    const reinicio = smooth(clamp01((u - 6.2) / 0.8));
    // la tapa baja y calza con rebote; con un vuelo de inclinación; al reiniciar vuelve a subir
    const cer = easeOutBack(clamp01((u - 0.2) / 1.2)) - reinicio;
    if (tapa.current) {
      tapa.current.position.y = 1.9 - 1.1 * cer;
      tapa.current.rotation.x = 0.35 * (1 - clamp01(cer));
    }
    // dos cintas doradas que crecen de abajo hacia arriba, una por eje
    const gA = smooth(clamp01((u - 1.6) / 0.8)) * (1 - reinicio);
    const gB = smooth(clamp01((u - 2.1) / 0.8)) * (1 - reinicio);
    if (cintaA.current) {
      cintaA.current.scale.set(0.22, Math.max(0.0001, ALTO_CINTA * gA), LARGO_CINTA);
      cintaA.current.position.y = (ALTO_CINTA * gA) / 2;
    }
    if (cintaB.current) {
      cintaB.current.scale.set(LARGO_CINTA, Math.max(0.0001, ALTO_CINTA * gB), 0.22);
      cintaB.current.position.y = (ALTO_CINTA * gB) / 2;
    }
    // el moño aparece girando
    const g3 = clamp01((u - 2.6) / 0.8);
    if (mono.current) {
      mono.current.scale.setScalar(Math.max(0.0001, easeOutBack(g3) * (1 - reinicio)));
      mono.current.rotation.y = (1 - g3) * Math.PI * 4;
    }
    // destellos dorados solo tras cerrar el moño
    if (brillos.current) {
      brillos.current.scale.setScalar(Math.max(0.0001, (1 - reinicio) * smooth(clamp01((u - 3.4) / 0.6))));
    }
    // al terminar, la caja salta y gira 360°
    const j = clamp01((u - 5) / 1.2);
    if (caja.current) {
      caja.current.position.y = 0.6 * Math.sin(Math.PI * j);
      caja.current.rotation.y = 2 * Math.PI * smooth(j);
    }
    // carretes que giran mientras se envuelve
    const giro = 4 * Math.PI * smooth(clamp01((u - 1.4) / 1.6));
    if (carreteI.current) carreteI.current.rotation.x = giro;
    if (carreteD.current) carreteD.current.rotation.x = giro;
  });

  return (
    <>
      <Taller reduced={reduced} corona={false} />
      <group ref={caja} scale={1.3}>
        {/* caja roja abierta con un osito dentro */}
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 0.03, 0]} scale={[1.3, 0.06, 1.3]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 0.35, 0.62]} scale={[1.3, 0.7, 0.06]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 0.35, -0.62]} scale={[1.3, 0.7, 0.06]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0.62, 0.35, 0]} scale={[0.06, 0.7, 1.3]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[-0.62, 0.35, 0]} scale={[0.06, 0.7, 1.3]} />
        <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0, 0.25, 0]} scale={0.2} />
        <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0, 0.45, 0]} scale={0.13} />
        <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[-0.09, 0.55, 0]} scale={0.04} />
        <mesh geometry={GEO.sphere} material={toon(PALETTE.renoCafe)} position={[0.09, 0.55, 0]} scale={0.04} />

        {/* tapa */}
        <mesh ref={tapa} geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0, 1.9, 0]} scale={[1.36, 0.1, 1.36]} />
        {/* cintas doradas (4 % mayores que la caja) y moño */}
        <mesh ref={cintaA} geometry={GEO.box} material={toon(PALETTE.oro)} position={[0, 0, 0]} scale={[0.22, 0.0001, LARGO_CINTA]} />
        <mesh ref={cintaB} geometry={GEO.box} material={toon(PALETTE.oro)} position={[0, 0, 0]} scale={[LARGO_CINTA, 0.0001, 0.22]} />
        <group ref={mono} position={[0, 0.95, 0]} scale={0.0001}>
          <mesh geometry={GEO.torus} material={toon(PALETTE.oro)} position={[-0.14, 0, 0]} scale={0.2} />
          <mesh geometry={GEO.torus} material={toon(PALETTE.oro)} position={[0.14, 0, 0]} scale={0.2} />
          <mesh geometry={GEO.sphere} material={toon(PALETTE.oro)} scale={0.07} />
        </group>
        <group ref={brillos} position={[0, 1.0, 0]} scale={0.0001}>
          <Destellos cantidad={30} area={[1.2, 0.8, 1.2]} color={PALETTE.oroSuave} tam={0.05} reduced={reduced} />
        </group>
      </group>

      {/* carretes de cinta a los lados */}
      <group ref={carreteI} position={[-1.7, 0.22, 0.5]}>
        <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} rotation={[0, 0, Math.PI / 2]} scale={[0.22, 0.25, 0.22]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0.13, 0.12, 0]} scale={[0.02, 0.04, 0.2]} />
      </group>
      <group ref={carreteD} position={[1.7, 0.22, 0.5]}>
        <mesh geometry={GEO.cylinder} material={toon(PALETTE.oro)} rotation={[0, 0, Math.PI / 2]} scale={[0.22, 0.25, 0.22]} />
        <mesh geometry={GEO.box} material={toon(PALETTE.rojo)} position={[0.13, 0.12, 0]} scale={[0.02, 0.04, 0.2]} />
      </group>

      <Duende seed={51} color={PALETTE.pino} gorro={PALETTE.rojo} accion="saludar" reduced={reduced} position={[-2.1, 0, 0.5]} scale={1.55} />
      <Duende seed={52} color={PALETTE.canela} gorro={PALETTE.pino} accion="saludar" reduced={reduced} position={[2.1, 0, 0.5]} scale={1.55} />
    </>
  );
}

// ---------- ESCENA 10: estrella ----------

const Q_ESTRELLA = 1.5;
/** Anillo de estrellitas que orbitan una estrella grande (plano inclinado). */
function Anillo({ reloj, radio, inclina, n, tam }: { reloj: () => number; radio: number; inclina: V3; n: number; tam: number }) {
  const refs = useRef<(THREE.Mesh | null)[]>([]);
  useFrame(() => {
    const s = reloj();
    for (let i = 0; i < n; i++) {
      const m = refs.current[i];
      if (!m) continue;
      const a = s * 0.9 + (i / n) * Math.PI * 2;
      m.position.set(radio * Math.cos(a), 0, radio * Math.sin(a));
      m.rotation.y = s * 2;
    }
  });
  return (
    <group rotation={inclina}>
      {Array.from({ length: n }, (_, i) => (
        <mesh key={i} ref={(el) => { refs.current[i] = el; }} geometry={STAR_GEO} material={glow('#fff1b0', 2)} scale={tam} />
      ))}
    </group>
  );
}

function EscEstrella({ reduced }: { reduced: boolean }) {
  const t = useReloj(reduced, Q_ESTRELLA);
  const estrella = useRef<THREE.Mesh>(null);

  useFrame(() => {
    const s = t();
    if (estrella.current) {
      // oscila ±0.45 rad para que nunca quede de canto
      estrella.current.rotation.y = 0.45 * Math.sin(s * 1.2);
      estrella.current.scale.setScalar(1 + 0.06 * Math.sin(s * 2.4));
    }
  });

  return (
    <>
      <Suelo />
      <Nieve reduced={reduced} />
      <Pino luces nevado position={[-3.8, 0, -2.2]} />
      <Pino luces nevado position={[3.8, 0, -2.6]} />

      <group position={[0, 3.05, -0.8]} scale={0.95}>
        <mesh ref={estrella} geometry={STAR_GEO} material={glow('#ffd76a', 2)} />
        <Anillo reloj={t} radio={1.5} inclina={[1.25, 0, 0.3]} n={6} tam={0.09} />
        <Anillo reloj={t} radio={1.9} inclina={[0.35, 0, -1.1]} n={6} tam={0.09} />
      </group>

      <Reno seed={61} narizRoja marcha="quieto" reduced={reduced} position={[-1.1, 0, 0.3]} scale={0.9} />
      <Duende seed={62} color={PALETTE.canela} gorro={PALETTE.rojo} accion="quieto" reduced={reduced} position={[1.1, 0, 0.5]} rotation={[-0.45, 0, 0]} scale={1.4} />
      <Destellos cantidad={40} area={[4, 3, 1.5]} position={[0, 2.2, 0]} reduced={reduced} />
    </>
  );
}

// ---------- catálogo ----------

export interface DefEscena {
  cielo: [string, string];
  camara: [number, number, number];
  mira: [number, number, number];
  noche?: boolean;
  Escena: (p: { reduced: boolean }) => JSX.Element;
}

export const ESCENAS: Record<StopIcon, DefEscena> = {
  carta: { cielo: ['#6b4128', '#c98a55'], camara: [0, 1.8, 7.2], mira: [0, 1.3, 0], Escena: EscCarta },
  taller: { cielo: ['#5a3520', '#b07a4a'], camara: [0, 2.4, 7.4], mira: [0, 2.2, 0], Escena: EscTaller },
  lupa: { cielo: ['#4f3a2a', '#a77b52'], camara: [0, 1.8, 6.9], mira: [0, 1.8, 0], Escena: EscLupa },
  regalo: { cielo: ['#6e2f2a', '#c27a5a'], camara: [0, 1.8, 6.5], mira: [0, 1.2, 0], Escena: EscRegalo },
  trineo: { cielo: ['#1d2f55', '#e8a06a'], camara: [-0.1, 1.75, 9.8], mira: [-0.1, 1.55, 0], Escena: EscTrineo },
  reno: { cielo: ['#33406e', '#f0b27a'], camara: [0.2, 1.9, 8.6], mira: [0.2, 1.2, 0], Escena: EscReno },
  montana: { cielo: ['#101b3f', '#5a6fa8'], camara: [0, 2.6, 12], mira: [0, 2.5, 0], noche: true, Escena: EscMontana },
  ciudad: { cielo: ['#0e1a3c', '#3f5a92'], camara: [0, 2.7, 11.5], mira: [0, 2.15, 0], noche: true, Escena: EscCiudad },
  arbol: { cielo: ['#5a2f22', '#b8693f'], camara: [0, 1.9, 8.6], mira: [0, 1.5, 0], Escena: EscArbol },
  estrella: { cielo: ['#16224a', '#7a6aa8'], camara: [0, 2, 9], mira: [0, 1.9, 0], noche: true, Escena: EscEstrella },
};
