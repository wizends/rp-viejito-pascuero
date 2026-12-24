import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { MapContainer, Marker, Polygon, Polyline, Popup, TileLayer, Tooltip, useMap, useMapEvents } from 'react-leaflet';
import { renderToStaticMarkup } from 'react-dom/server';
import { AnimatePresence, motion } from 'framer-motion';
import { clsx } from 'clsx';
import { Home, Maximize2, Navigation } from 'lucide-react';
import { Swap, fadeUp, lifecycle } from '@/lib/motion';
import { useReducedMotion } from '@/lib/useReducedMotion';
import { POLO_NORTE, distanciaKm, flightRoute, formatDateTime, viajeKm } from '@/lib/time';
import type { Stop } from '@/lib/types';
import { SleighIcon, StopGlyph } from '@/components/ui/Icons';
import { ANDES_PEAKS, CASQUETE, CONTINENTES, HIELOS } from './mundo';
import './stages.css';

const TILES = import.meta.env.VITE_MAP_TILES_URL as string | undefined;
const COLOR = { pino: '#2f6b3d', oro: '#d9a441', rojo: '#b8352b', cafe: '#4a2e1e', crema: '#fbf6ec', ruta: '#7a5236' };
/** Líneas punteadas de fondo: paralelos de referencia (Círculo Polar, trópicos y ecuador). */
const LATITUDES = [66.5, 23.4, 0, -23.4];
const paralelo = (lat: number): [number, number][] => [
  [lat, -180],
  [lat, 180],
];
const ESTILO_HIELO = { color: '#dfe9ea', weight: 2, fillColor: '#ffffff', fillOpacity: 1, interactive: false };
const botonBase =
  'inline-flex items-center gap-1.5 rounded-full px-3 py-2 text-xs font-extrabold text-tinta shadow-papel transition-colors hover:bg-oro-suave focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-oro disabled:opacity-50';

const html = (node: React.ReactElement) => renderToStaticMarkup(node);

function stopIcon(stop: Stop, done: boolean, current: boolean) {
  return L.divIcon({
    className: '',
    iconSize: [36, 36],
    iconAnchor: [18, 18],
    html: html(
      <span
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 36,
          height: 36,
          borderRadius: 999,
          background: done ? COLOR.pino : current ? COLOR.oro : COLOR.crema,
          color: done ? '#fff' : COLOR.cafe,
          border: `3px solid ${COLOR.crema}`,
          boxShadow: current ? `0 0 0 6px rgb(217 164 65 / .35), 0 6px 12px -4px rgb(74 46 30 / .5)` : '0 6px 12px -4px rgb(74 46 30 / .45)',
        }}
      >
        <StopGlyph icon={stop.icono} size={17} />
      </span>,
    ),
  });
}

/** Etiqueta de lugar (Polo Norte, destino). `dx` la corre en px para que no tape al trineo. */
function placeIcon(text: string, emoji: string, dx = 0) {
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    html: html(
      <span
        style={{
          position: 'absolute',
          transform: `translate(calc(-50% + ${dx}px), -50%)`,
          whiteSpace: 'nowrap',
          padding: '4px 10px',
          borderRadius: 999,
          background: COLOR.crema,
          color: COLOR.cafe,
          font: '800 12px Nunito, system-ui, sans-serif',
          boxShadow: '0 4px 10px -4px rgb(74 46 30 / .5)',
          border: `2px solid ${COLOR.oro}`,
        }}
      >
        {emoji} {text}
      </span>,
    ),
  });
}

const peakIcon = L.divIcon({
  className: '',
  iconSize: [22, 16],
  iconAnchor: [11, 14],
  html: html(
    <svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">
      <path d="M1 15 L8 3 L12 9 L15 5 L21 15Z" fill="#a98a72" stroke="#7c6553" strokeWidth="1" />
      <path d="M8 3 L6 7 L8 6 L10 7Z" fill="#fff" />
    </svg>,
  ),
});

const sleighIcon = L.divIcon({
  className: 'trineo-marker',
  iconSize: [44, 44],
  iconAnchor: [22, 46],
  html: html(
    <span className="trineo-mece" style={{ color: COLOR.rojo, filter: 'drop-shadow(0 0 6px rgb(217 164 65 / .9)) drop-shadow(0 4px 3px rgb(74 46 30 / .35))' }}>
      <SleighIcon size={44} />
    </span>,
  ),
});

/** Las montañitas de los Andes solo aparecen con zoom suficiente, para no ensuciar el mapa de lejos. */
function Andes() {
  const map = useMap();
  const [ver, setVer] = useState(() => map.getZoom() >= 2.5);
  useMapEvents({ zoomend: () => setVer(map.getZoom() >= 2.5) });
  if (!ver) return null;
  return (
    <>
      {ANDES_PEAKS.map((p) => (
        <Marker key={p.join()} position={p} icon={peakIcon} interactive={false} keyboard={false} />
      ))}
    </>
  );
}

interface ParadaProps {
  stop: Stop;
  index: number;
  current: boolean;
  onSelect?: (i: number) => void;
}

/** Parada en el mapa: el icono se memoriza (no cambia cada segundo) y el Popup cuenta la etapa. */
const ParadaMarker = memo(function ParadaMarker({ stop, index, current, onSelect }: ParadaProps) {
  const hecha = !!stop.completed_at;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const icon = useMemo(() => stopIcon(stop, hecha, current), [stop.id, stop.icono, hecha, current]);
  const km = Math.round(distanciaKm([90, 0], [stop.lat!, stop.lng!])).toLocaleString('es-CL');
  return (
    <Marker position={[stop.lat!, stop.lng!]} icon={icon} keyboard>
      <Tooltip direction="top" offset={[0, -16]}>
        {stop.nombre}
      </Tooltip>
      <Popup minWidth={190} maxWidth={240}>
        <div className="space-y-1">
          <p className="font-extrabold">{stop.nombre}</p>
          <p className="text-xs font-bold text-tinta-suave">{hecha ? '¡Listo!' : current ? 'Ocurriendo ahora' : 'Próximamente'}</p>
          <p className="text-xs">{formatDateTime(stop.completed_at ?? stop.eta)}</p>
          <p className="text-xs">A {km} km del Polo Norte</p>
          {onSelect && (
            <button
              type="button"
              onClick={() => onSelect(index)}
              className="mt-1 rounded-full bg-oro px-3 py-1 text-xs font-extrabold text-tinta hover:bg-oro-suave"
            >
              Ver esta etapa
            </button>
          )}
        </div>
      </Popup>
    </Marker>
  );
});

function Cifra({ titulo, valor }: { titulo: string; valor: number }) {
  return (
    <div>
      <p className="font-display text-xl sm:text-2xl font-extrabold text-marino">{valor.toLocaleString('es-CL')} km</p>
      <p className="text-xs font-bold text-tinta-suave">{titulo}</p>
    </div>
  );
}

interface SleighMapProps {
  stops: Stop[];
  onSelect?: (i: number) => void;
}

/** Mapa de cuento: el trineo sale del Polo Norte y vuela por la ruta hasta tu ciudad. */
export function SleighMap({ stops, onSelect }: SleighMapProps) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  const reduced = useReducedMotion();
  const [map, setMap] = useState<L.Map | null>(null);
  const [siguiendo, setSiguiendo] = useState(false);
  // true cuando el usuario ya movió el mapa: entonces no lo reencuadramos solos
  const tocado = useRef(false);

  const route = useMemo(() => flightRoute(stops, now), [stops, now]);
  const geo = useMemo(() => stops.filter((s) => s.lat != null && s.lng != null), [stops]);
  const firstPending = stops.findIndex((s) => !s.completed_at);
  const destination = geo[geo.length - 1];
  const km = route ? viajeKm(route) : null;
  const pct = km && km.total > 0 ? Math.min(100, Math.round((km.volados / km.total) * 100)) : 0;
  const listas = stops.filter((s) => s.completed_at).length;
  const sleighLat = route?.sleigh.lat;
  const sleighLng = route?.sleigh.lng;
  // todo el viaje (la curva incluida) o, sin ruta, desde el Polo hasta el sur de Chile
  const encuadre: [number, number][] = route ? [...route.segments.flat(), ...route.points, POLO_NORTE] : [POLO_NORTE, [-35, -70]];
  // solo cambia cuando cambian las coordenadas de las paradas, no en cada segundo
  const clave = route ? route.points.map((p) => p.join(',')).join(';') : '';

  const poloIcon = useMemo(() => placeIcon('Polo Norte', '❄️', -80), []);
  const ciudadIcon = useMemo(() => placeIcon('Tu ciudad', '🏠', 80), []);

  const verTodo = () => {
    if (!map) return;
    tocado.current = false;
    map.fitBounds(L.latLngBounds(encuadre), { padding: [48, 56], animate: !reduced, maxZoom: 4 });
  };
  // el ResizeObserver usa siempre la versión más reciente de verTodo
  const verTodoRef = useRef(verTodo);
  useEffect(() => {
    verTodoRef.current = verTodo;
  });

  // encuadre al montar y cuando cambian las paradas
  useEffect(() => {
    if (map) verTodoRef.current();
  }, [map, clave]);

  // eventos del mapa: movimiento manual, rueda solo con clic, y reencuadre al cambiar de tamaño
  useEffect(() => {
    if (!map) return;
    const el = map.getContainer();
    const alMover = () => {
      tocado.current = true;
      setSiguiendo(false);
    };
    const alClicZoom = (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('.leaflet-control-zoom')) tocado.current = true;
    };
    const activarRueda = () => map.scrollWheelZoom.enable();
    const desactivarRueda = () => map.scrollWheelZoom.disable();
    const ro = new ResizeObserver(() => {
      map.invalidateSize();
      if (!tocado.current) verTodoRef.current();
    });
    map.on('dragstart', alMover);
    el.addEventListener('click', alClicZoom);
    el.addEventListener('click', activarRueda);
    el.addEventListener('mouseleave', desactivarRueda);
    ro.observe(el);
    return () => {
      map.off('dragstart', alMover);
      el.removeEventListener('click', alClicZoom);
      el.removeEventListener('click', activarRueda);
      el.removeEventListener('mouseleave', desactivarRueda);
      ro.disconnect();
    };
  }, [map]);

  // siguiendo al trineo: lo centra a medida que vuela (el zoom lo deja el usuario)
  useEffect(() => {
    if (!map || !siguiendo || sleighLat === undefined || sleighLng === undefined) return;
    map.panTo([sleighLat, sleighLng], { animate: !reduced });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, sleighLat, sleighLng]);

  const verViaje = () => {
    setSiguiendo(false);
    verTodo();
  };
  const seguirTrineo = () => {
    if (!map || !route) return;
    if (siguiendo) {
      setSiguiendo(false);
      return;
    }
    tocado.current = true;
    setSiguiendo(true);
    map.flyTo([route.sleigh.lat, route.sleigh.lng], 3.5, { animate: !reduced });
  };
  const verCiudad = () => {
    if (!map || !destination) return;
    tocado.current = true;
    setSiguiendo(false);
    map.flyTo([destination.lat!, destination.lng!], TILES ? 5 : 4, { animate: !reduced });
  };

  return (
    <div>
      <div className="relative h-[520px] lg:h-[680px] overflow-hidden rounded-[1.6rem] ring-[6px] ring-crema shadow-papel">
        <MapContainer
          ref={setMap}
          crs={TILES ? L.CRS.EPSG3857 : L.CRS.EPSG4326}
          center={[25, -70]}
          zoom={1}
          minZoom={0.5}
          maxZoom={TILES ? 9 : 6}
          zoomSnap={0.25}
          zoomDelta={0.75}
          scrollWheelZoom={false}
          worldCopyJump={false}
          maxBounds={[
            [-95, -200],
            [105, 200],
          ]}
          maxBoundsViscosity={0.8}
          attributionControl={!!TILES}
          className="h-full w-full"
          aria-label="Mapa del viaje del trineo"
        >
          {TILES ? (
            <TileLayer url={TILES} attribution="&copy; OpenStreetMap" />
          ) : (
            <>
              {LATITUDES.map((lat) => (
                <Polyline key={lat} positions={paralelo(lat)} pathOptions={{ color: '#ffffff', weight: 1, opacity: 0.5, dashArray: '4 8', interactive: false }} />
              ))}
              {CONTINENTES.map((c, i) => (
                <Polygon key={`tierra-${i}`} positions={c} pathOptions={{ color: '#d8c3a0', weight: 2, opacity: 1, fillColor: '#f7eedd', fillOpacity: 1, interactive: false }} />
              ))}
              {HIELOS.filter((h) => h !== CASQUETE).map((h, i) => (
                <Polygon key={`hielo-${i}`} positions={h} pathOptions={ESTILO_HIELO} />
              ))}
              <Andes />
              <Polygon positions={CASQUETE} pathOptions={{ ...ESTILO_HIELO, fillOpacity: 0.85 }} />
            </>
          )}

          {/* ruta completa (por recorrer) */}
          {route?.segments.map((seg, i) => (
            <Polyline key={i} positions={seg} pathOptions={{ color: COLOR.ruta, weight: 3, opacity: 0.55, dashArray: '2 9', lineCap: 'round' }} />
          ))}
          {/* tramo ya recorrido */}
          {route && route.flown.length > 1 && (
            <Polyline positions={route.flown} pathOptions={{ color: COLOR.oro, weight: 5, opacity: 1, lineCap: 'round', className: 'estela-estrellas' }} />
          )}

          <Marker position={POLO_NORTE} icon={poloIcon}>
            <Popup minWidth={190} maxWidth={240}>
              <p className="font-extrabold">Taller del Viejito Pascuero</p>
              <p className="text-xs font-bold text-tinta-suave">
                {listas} de {stops.length} etapas listas
              </p>
            </Popup>
          </Marker>
          {geo.map((s) => {
            const idx = stops.indexOf(s);
            return <ParadaMarker key={s.id} stop={s} index={idx} current={idx === firstPending} onSelect={onSelect} />;
          })}
          {destination && <Marker position={[destination.lat!, destination.lng!]} icon={ciudadIcon} interactive={false} keyboard={false} />}
          {route && (
            <Marker
              position={[route.sleigh.lat, route.sleigh.lng]}
              icon={sleighIcon}
              zIndexOffset={1000}
              title={route.departed ? 'Trineo del Viejito Pascuero en camino' : 'Trineo esperando en el Polo Norte'}
            >
              <Popup minWidth={190} maxWidth={240} offset={[0, -34]}>
                <p className="font-extrabold">Al trineo le faltan {(km?.faltan ?? 0).toLocaleString('es-CL')} km</p>
              </Popup>
            </Marker>
          )}
        </MapContainer>

        {/* botones de vista */}
        <div className="absolute right-3 top-3 z-[500] flex flex-col items-end gap-2">
          <button type="button" onClick={verViaje} className={clsx(botonBase, 'bg-crema')}>
            <Maximize2 size={14} aria-hidden="true" /> Viaje completo
          </button>
          <button
            type="button"
            aria-pressed={siguiendo}
            disabled={!route}
            onClick={seguirTrineo}
            className={clsx(botonBase, siguiendo ? 'bg-oro' : 'bg-crema')}
          >
            <Navigation size={14} aria-hidden="true" /> Seguir al trineo
          </button>
          {destination && (
            <button type="button" onClick={verCiudad} className={clsx(botonBase, 'bg-crema')}>
              <Home size={14} aria-hidden="true" /> Tu ciudad
            </button>
          )}
        </div>

        {/* leyenda */}
        <AnimatePresence>
          {route && (
            <motion.div key="leyenda" {...lifecycle} variants={fadeUp} className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-xl bg-crema/95 px-3 py-2 text-xs font-bold text-tinta shadow-papel">
              <p className="flex items-center gap-2">
                <span className="inline-block h-1.5 w-6 rounded-full bg-oro" /> Recorrido
              </p>
              <p className="mt-1 flex items-center gap-2">
                <span className="inline-block w-6 border-t-[3px] border-dotted border-[#7a5236]" /> Por recorrer
              </p>
              <Swap id={route.departed ? 'vuela' : 'espera'}>
                <p className="mt-1 text-tinta-suave">{route.departed ? '¡El trineo va en camino!' : 'El trineo espera en el Polo Norte.'}</p>
              </Swap>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {geo.length === 0 && (
            <motion.p
              key="sin-mapa"
              {...lifecycle}
              variants={fadeUp}
              className="pointer-events-none absolute inset-x-6 bottom-6 z-[500] rounded-xl bg-crema/95 p-3 text-center text-sm font-bold text-marino"
            >
              Cuando las paradas tengan coordenadas, aquí verás volar el trineo.
            </motion.p>
          )}
        </AnimatePresence>
      </div>

      {/* cifras del viaje */}
      {km && (
        <div className="mt-4 rounded-galleta bg-white p-5 shadow-papel">
          <div className="grid grid-cols-3 gap-3 text-center">
            <Cifra titulo="Viaje completo" valor={km.total} />
            <Cifra titulo="Ya voló" valor={km.volados} />
            <Cifra titulo="Le falta" valor={km.faltan} />
          </div>
          <div role="progressbar" aria-label="Avance del trineo" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} className="relative mt-5 h-[10px] rounded-full bg-hielo">
            <motion.div
              className="absolute inset-y-0 left-0 rounded-full bg-oro"
              initial={false}
              animate={{ width: `${pct}%` }}
              transition={{ duration: reduced ? 0 : 1.2, ease: [0.22, 1, 0.36, 1] }}
            />
            <motion.div
              className="absolute top-1/2 h-0 w-0"
              initial={false}
              animate={{ left: `${pct}%` }}
              transition={{ duration: reduced ? 0 : 1.2, ease: [0.22, 1, 0.36, 1] }}
            >
              <SleighIcon size={26} className="absolute -translate-x-1/2 -translate-y-1/2 text-rojo" />
            </motion.div>
          </div>
        </div>
      )}
    </div>
  );
}
