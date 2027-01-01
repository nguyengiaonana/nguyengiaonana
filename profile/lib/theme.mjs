export const THEMES = {
  light: {
    mode: 'light',
    card: '#FAFAFA',
    border: '#E0E0E0',
    text: '#111111',
    secondary: '#666666',
    squares: ['#EFEFEF', '#D4D4D4', '#A3A3A3', '#525252', '#171717'],
    // 7 shades from lightest to darkest for portrait on light card
    portraitShades: [
      '#EFEFEF',
      '#D4D4D4',
      '#B0B0B0',
      '#858585',
      '#5C5C5C',
      '#333333',
      '#111111',
    ],
    accent: '#171717',
    accentBright: '#404040',
    badgeBg: '#EFEFEF',
    badgeText: '#666666',
  },
  dark: {
    mode: 'dark',
    card: '#0D0D0D',
    border: '#262626',
    text: '#FAFAFA',
    secondary: '#A3A3A3',
    squares: ['#1A1A1A', '#333333', '#595959', '#999999', '#F5F5F5'],
    // Flipped 7 shades for dark card so highlights read brightly as a face
    portraitShades: [
      '#262626',
      '#424242',
      '#666666',
      '#8C8C8C',
      '#B5B5B5',
      '#DBDBDB',
      '#FAFAFA',
    ],
    accent: '#F5F5F5',
    accentBright: '#FFFFFF',
    badgeBg: '#1A1A1A',
    badgeText: '#A3A3A3',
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

export function wrapSvg({ width, height, theme, fontCss, extraCss = '', body, title }) {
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
