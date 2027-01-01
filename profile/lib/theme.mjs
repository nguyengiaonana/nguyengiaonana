export const THEMES = {
  light: {
    mode: 'light',
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    secondary: '#7A5E5A',
    squares: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    // 7 shades from lightest to darkest for portrait on light card
    portraitShades: [
      '#F8DDD8',
      '#F5B8AF',
      '#EE857A',
      '#E1141A',
      '#B80F14',
      '#84080C',
      '#470508',
    ],
    accent: '#E1141A',
    accentBright: '#FF4D52',
    badgeBg: '#F1E2DD',
    badgeText: '#7A5E5A',
  },
  dark: {
    mode: 'dark',
    card: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    secondary: '#A98F8B',
    squares: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    // Flipped 7 shades for dark card so highlights read brightly as a face
    portraitShades: [
      '#3B090D',
      '#640E14',
      '#9A1218',
      '#C8141B',
      '#E8393F',
      '#F48380',
      '#FBF3EC',
    ],
    accent: '#FF5A5E',
    accentBright: '#FF9A9C',
    badgeBg: '#24100F',
    badgeText: '#A98F8B',
  },
};

export function escapeXml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function wrapSvg({ width, height, theme, fontCss, extraCss, body, title }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(title)}">
  <title>${escapeXml(title)}</title>
  <style>
    ${fontCss}
    svg {
      font-family: 'JetBrains Mono', monospace;
    }
    .card-bg {
      fill: ${theme.card};
      stroke: ${theme.border};
      stroke-width: 1.5;
    }
    .text-main {
      fill: ${theme.text};
      font-family: 'JetBrains Mono', monospace;
    }
    .text-sec {
      fill: ${theme.secondary};
      font-family: 'JetBrains Mono', monospace;
    }
    ${extraCss}
    @media (prefers-reduced-motion: reduce) {
      *, *::before, *::after {
        animation: none !important;
        transition: none !important;
      }
      .anim-pop, .anim-drop, .anim-flip, .anim-line, .anim-fade, .anim-sweep {
        opacity: 1 !important;
        transform: none !important;
        stroke-dashoffset: 0 !important;
      }
    }
  </style>
  <rect class="card-bg" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12" ry="12"/>
  ${body}
</svg>
`;
}

export function sampleBadge(theme, x, y) {
  return `
    <g transform="translate(${x}, ${y})">
      <rect x="0" y="0" width="96" height="22" rx="4" fill="${theme.badgeBg}" stroke="${theme.border}" stroke-width="1"/>
      <text x="48" y="14.5" text-anchor="middle" font-size="10" font-weight="700" class="text-sec">Sample data</text>
    </g>
  `;
}
