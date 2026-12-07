/**
 * mundekoPin — isotipo Mundeko como marcador de mapa.
 *
 * Se inyecta en el HTML del WebView (`leafletMapHtml.ts`): el pin se dibuja como
 * SVG inline, así que no hace falta ningún asset en `assets/` ni una petición de
 * red. Nítido en cualquier zoom y con los colores de la app de entrega.
 *
 * Geometría idéntica a `brand/src/logo.tsx` y a `public/brand/` (fuente de
 * verdad: `brand/scripts/build.mjs`). Si cambia la geometría, regenerar ambas.
 *
 * Relleno plano (el sistema no admite degradados decorativos) con halo blanco
 * para que el pin se lea sobre cualquier tile, órbita en el tono oscuro del
 * color de relleno y texto con contraste calculado por luminancia.
 */

// ── Geometría maestra (viewBox 1024×1024) — igual que logo.tsx ───────────────
const PIN_PATH = 'M272.5 545.2 L512 940 L751.5 545.2 A280 280 0 1 0 272.5 545.2 Z';
const ORBIT_BACK = 'M152.4 512 A440 190 -20 0 1 728.8 278.5 A440 190 -20 0 1 871.6 512';
const ORBIT_FRONT = 'M871.6 512 A440 190 -20 0 1 295.2 745.5 A440 190 -20 0 1 152.4 512';
const M_PATH = 'M350 518 L350 282 L512 432 L674 282 L674 518';

const RING_W = 58;
const CHANNEL_W = 94;
const M_STROKE = 68;
/** Halo blanco (mitad del grosor) alrededor del pin para contraste con el mapa. */
const HALO_W = 46;
/**
 * Anillo de tinta (mitad del grosor) para marcar el primer/último destino de la
 * ruta: se pinta por DEBAJO del halo, así solo asoma por fuera y queda como el
 * borde de una pegatina. Grosor fino a escala de mapa (~0.8 px a 44 px).
 */
const INK_RING_W = 16;
const INK_RING_COLOR = '#111827';

/**
 * Lienzo que encierra el isotipo completo: disco del pin (y≈120…680) + órbita
 * rotada (rx 440 / ry 190 / −20° → x 64…960) + punta del pin (y 940) + halo y
 * anillo de tinta. Empezaba en y=240 y recortaba la parte superior del disco:
 * el pin se veía "cortado arriba".
 */
const VIEWBOX = { x: 64, y: 80, w: 896, h: 900 };
/** Punto del pin que debe caer sobre la coordenada. */
const TIP_Y = 940;
/** Centro del disco del pin, por encima del cruce de la órbita frontal. */
const LABEL_X = 512;
const LABEL_Y = 480;
const LABEL_FONT = 'Inter,system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';

// ── Presets de color ──────────────────────────────────────────────────────────

/**
 * Paleta de los pines de mapa:
 *  - brand:     pin de posición (dirección, checkout) — Azul Intenso #0D6EFD,
 *               más vivo que el Azul En Progreso (#2196F3) para que destaque
 *               sobre los tiles del mapa.
 *  - courier:   mensajero (delivery) — mismo Azul Intenso.
 *  - location:  destinos/ubicaciones (delivery) — Ámbar Pendiente.
 */
export const MUNDEKO_PIN_COLORS = {
    brand: { fill: '#0D6EFD', accent: '#0A53BE', textColor: '#FFFFFF' },
    courier: { fill: '#0D6EFD', accent: '#0A53BE', textColor: '#FFFFFF' },
    location: { fill: '#FFCC00', accent: '#C99700', textColor: '#111827' }
} as const;

// ── Color ─────────────────────────────────────────────────────────────────────

function parseHex(hex: string): { r: number; g: number; b: number } | null {
    const match = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
    if (!match) return null;
    const value = parseInt(match[1], 16);
    return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

/** Luminancia relativa sRGB (0…1); `null` si el color no es #rrggbb. */
function luminance(hex: string): number | null {
    const c = parseHex(hex);
    if (!c) return null;
    return (0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b) / 255;
}

/** Oscurece un color mezclándolo con negro (0…1). Devuelve el original si no es #rrggbb. */
export function darken(hex: string, amount: number): string {
    const c = parseHex(hex);
    if (!c) return hex;
    const f = (v: number): number => Math.max(0, Math.min(255, Math.round(v * (1 - amount))));
    return `#${[f(c.r), f(c.g), f(c.b)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * Color del texto dentro del disco: tinta sobre fondos claros, blanco sobre
 * oscuros. Umbral 0.55: deja el #00bcd4 y el #9e9e9e con texto tinta (el
 * blanco no llega a 3:1 de contraste en ninguno de los dos).
 */
export function pinTextColor(fill: string): string {
    const l = luminance(fill);
    if (l === null) return '#FFFFFF';
    return l > 0.55 ? '#111827' : '#FFFFFF';
}

// ── Geometría del marcador ────────────────────────────────────────────────────

export interface PinGeometry {
    width: number;
    height: number;
    /** Punto (px) del `divIcon` que se alinea con la coordenada: la punta. */
    anchor: [number, number];
}

/**
 * Tamaño y ancla del marcador. El alto deriva del aspecto real del lienzo
 * (896×900) para que el SVG no se deforme, y el ancla cae en la punta del pin.
 */
export function pinGeometry(width = 44): PinGeometry {
    const w = width;
    const h = Math.round((w * VIEWBOX.h) / VIEWBOX.w);
    const anchor: [number, number] = [
        Math.round(((LABEL_X - VIEWBOX.x) / VIEWBOX.w) * w),
        Math.round(((TIP_Y - VIEWBOX.y) / VIEWBOX.h) * h)
    ];
    return { width: w, height: h, anchor };
}

// ── SVG ───────────────────────────────────────────────────────────────────────

export interface MundekoPinOptions {
    /** Color de relleno del pin (#rrggbb). */
    fill: string;
    /** Color de la órbita; por defecto `fill` oscurecido un 25%. */
    accent?: string;
    /**
     * Texto dentro del disco. Omitido o vacío → monograma M de marca.
     * Dígitos: el tamaño baja con la longitud para que no desborde el disco.
     */
    label?: string;
    /** Color del texto/monograma; por defecto según luminancia de `fill`. */
    textColor?: string;
    /** Ancho del marcador en px (el alto y el ancla se derivan). */
    size?: number;
    /** Id único de `mask`; los marcadores comparten DOM y los ids deben serlo. */
    uid?: string;
    /**
     * Añade un contorno de tinta fino alrededor del pin completo. Se usa para
     * marcar el primer/último destino de la ruta sin cambiar su color.
     */
    ring?: boolean;
    /** Color del anillo de tinta; por defecto `#111827`. */
    ringColor?: string;
}

let uidCounter = 0;

function escapeXml(value: string): string {
    return value.replace(/[<>&'"]/g, (c) =>
        ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c] as string
    );
}

/** Tamaño de fuente del label: cabe en el disco del pin (r=280). */
function labelFontSize(label: string): number {
    if (label.length <= 1) return 340;
    if (label.length === 2) return 250;
    return 190;
}

/**
 * SVG del isotipo en el lienzo del marcador.
 *
 * Capas (misma construcción que `Logo`): halo blanco → órbita trasera → pin con
 * el canal enmascarado → monograma/label → órbita frontal. El canal hace que la
 * órbita frontal flote por encima del pin en lugar de cortarlo en seco.
 */
export function mundekoPinSvg(options: MundekoPinOptions): string {
    const size = options.size ?? 44;
    const geo = pinGeometry(size);
    const uid = options.uid ?? `mdk-pin-${++uidCounter}`;
    const fill = options.fill;
    const accent = options.accent ?? darken(fill, 0.25);
    const textColor = options.textColor ?? pinTextColor(fill);
    const label = options.label?.trim() ?? '';

    // `y` = línea base: centro óptico del label (LABEL_Y) + media altura de
    // mayúscula (~0.72em). Sin `dominant-baseline`, que no es fiable en todos
    // los WebViews de Android/iOS donde corre la app de entrega.
    const fontSize = labelFontSize(label);
    const labelSvg = label
        ? `<text x="${LABEL_X}" y="${Math.round(LABEL_Y + fontSize * 0.36)}" text-anchor="middle" font-family="${LABEL_FONT}" font-weight="700" font-size="${fontSize}" fill="${escapeXml(textColor)}">${escapeXml(label)}</text>`
        : `<path d="${M_PATH}" stroke="${escapeXml(textColor)}" stroke-width="${M_STROKE}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;

    return (
        `<svg xmlns="http://www.w3.org/2000/svg" width="${geo.width}" height="${geo.height}" viewBox="${VIEWBOX.x} ${VIEWBOX.y} ${VIEWBOX.w} ${VIEWBOX.h}" fill="none" aria-hidden="true">` +
        `<defs><mask id="${uid}-mask" maskUnits="userSpaceOnUse" x="0" y="0" width="1024" height="1024">` +
        `<rect width="1024" height="1024" fill="#FFFFFF"/>` +
        `<path d="${ORBIT_FRONT}" stroke="#000000" stroke-width="${CHANNEL_W}" fill="none"/>` +
        `</mask></defs>` +
        // anillo de tinta (opcional): por debajo del halo, solo asoma por fuera
        (options.ring
            ? `<path d="${PIN_PATH}" fill="${escapeXml(options.ringColor ?? INK_RING_COLOR)}" stroke="${escapeXml(options.ringColor ?? INK_RING_COLOR)}" stroke-width="${HALO_W + INK_RING_W * 2}" stroke-linejoin="round"/>`
            : '') +
        // halo: silueta del pin expandida, para separarla del tile
        `<path d="${PIN_PATH}" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="${HALO_W}" stroke-linejoin="round"/>` +
        `<path d="${ORBIT_BACK}" fill="none" stroke="${escapeXml(accent)}" stroke-width="${RING_W}" stroke-linecap="round"/>` +
        `<path d="${PIN_PATH}" fill="${escapeXml(fill)}" mask="url(#${uid}-mask)"/>` +
        labelSvg +
        `<path d="${ORBIT_FRONT}" fill="none" stroke="${escapeXml(accent)}" stroke-width="${RING_W}" stroke-linecap="round"/>` +
        `</svg>`
    );
}

export interface MundekoPinHtmlOptions extends MundekoPinOptions {
    /** Contador superior derecho (entregas, grupos de la ruta). 0/omitido = sin badge. */
    badge?: number;
    /** Color del badge; por defecto rojo de alerta `#f44336`. */
    badgeColor?: string;
}

/**
 * HTML del marcador: el SVG a tamaño exacto + badge opcional desbordando por
 * la esquina superior derecha (el disco queda libre, el badge va fuera).
 */
export function mundekoPinHtml(options: MundekoPinHtmlOptions): string {
    const geo = pinGeometry(options.size ?? 44);
    const badge =
        options.badge && options.badge > 0
            ? `<div style="position:absolute;top:-7px;right:-4px;min-width:18px;height:18px;padding:0 4px;border-radius:9px;background:${escapeXml(options.badgeColor ?? '#f44336')};color:#FFFFFF;font-family:${LABEL_FONT};font-size:10px;font-weight:700;display:flex;align-items:center;justify-content:center;box-shadow:0 1px 3px rgba(0,0,0,.3)">${options.badge}</div>`
            : '';

    return `<div style="position:relative;width:${geo.width}px;height:${geo.height}px">${mundekoPinSvg(options)}${badge}</div>`;
}
