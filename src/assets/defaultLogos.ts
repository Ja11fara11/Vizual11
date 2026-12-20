export interface BuiltinLogo {
  id: string;
  name: string;
  svg: string;
  dataUrl: string;
}

function encodeSvgDataUrl(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

const APERTURE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <g fill="#FFFFFF">
    <circle cx="256" cy="256" r="218" stroke="#FFFFFF" stroke-width="18" fill="none"/>
    <path d="M256 68 L314 198 L256 170 Z"/>
    <path d="M418.8 162 L334.6 277.6 L329.8 214.2 Z"/>
    <path d="M418.8 350 L276.6 335.6 L329.8 297.8 Z"/>
    <path d="M256 444 L198 314 L256 342 Z"/>
    <path d="M93.2 350 L177.4 234.4 L182.2 297.8 Z"/>
    <path d="M93.2 162 L235.4 176.4 L182.2 214.2 Z"/>
    <circle cx="256" cy="256" r="46"/>
  </g>
</svg>`;

const MONOLITH_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <g fill="#FFFFFF">
    <rect x="64" y="132" width="52" height="248" rx="4"/>
    <rect x="136" y="72" width="52" height="368" rx="4"/>
    <rect x="208" y="168" width="96" height="176" rx="4"/>
    <rect x="324" y="72" width="52" height="368" rx="4"/>
    <rect x="396" y="132" width="52" height="248" rx="4"/>
    <rect x="208" y="102" width="96" height="36" rx="4"/>
    <rect x="208" y="374" width="96" height="36" rx="4"/>
  </g>
</svg>`;

const RESONANCE_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <g stroke="#FFFFFF" stroke-width="26" stroke-linecap="round" fill="none">
    <circle cx="256" cy="256" r="204" stroke-dasharray="180 68"/>
    <path d="M116 256 C158 106, 206 106, 256 256 C306 406, 354 406, 396 256"/>
    <path d="M148 256 C182 152, 218 152, 256 256 C294 360, 330 360, 364 256" stroke-width="14"/>
  </g>
  <circle cx="256" cy="256" r="28" fill="#FFFFFF"/>
</svg>`;

const VERTEX_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" fill="none">
  <polygon points="256,42 456,396 56,396" stroke="#FFFFFF" stroke-width="22" stroke-linejoin="miter" fill="none"/>
  <polygon points="256,142 368,342 144,342" fill="#FFFFFF"/>
  <polygon points="256,222 308,314 204,314" fill="#09090b"/>
  <rect x="196" y="424" width="120" height="22" fill="#FFFFFF"/>
</svg>`;

export const BUILTIN_LOGOS: BuiltinLogo[] = [
  {
    id: 'aperture',
    name: 'Aperture',
    svg: APERTURE_SVG,
    dataUrl: encodeSvgDataUrl(APERTURE_SVG),
  },
  {
    id: 'monolith',
    name: 'Monolith',
    svg: MONOLITH_SVG,
    dataUrl: encodeSvgDataUrl(MONOLITH_SVG),
  },
  {
    id: 'resonance',
    name: 'Resonance',
    svg: RESONANCE_SVG,
    dataUrl: encodeSvgDataUrl(RESONANCE_SVG),
  },
  {
    id: 'vertex',
    name: 'Vertex',
    svg: VERTEX_SVG,
    dataUrl: encodeSvgDataUrl(VERTEX_SVG),
  },
];
