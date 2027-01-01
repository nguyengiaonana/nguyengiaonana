import * as simpleIcons from 'simple-icons';

const NAME_TO_KEY = {
  'javascript': 'siJavascript',
  'typescript': 'siTypescript',
  'node.js': 'siNodedotjs',
  'nodejs': 'siNodedotjs',
  'react': 'siReact',
  'next.js': 'siNextdotjs',
  'nextjs': 'siNextdotjs',
  'python': 'siPython',
  'html5': 'siHtml5',
  'html': 'siHtml5',
  'css3': 'siCss',
  'css': 'siCss',
  'tailwind css': 'siTailwindcss',
  'tailwindcss': 'siTailwindcss',
  'git': 'siGit',
  'github': 'siGithub',
  'docker': 'siDocker',
  'postgresql': 'siPostgresql',
  'postgres': 'siPostgresql',
  'mongodb': 'siMongodb',
  'figma': 'siFigma',
  'linux': 'siLinux',
  'instagram': 'siInstagram',
  'tiktok': 'siTiktok',
  'facebook': 'siFacebook',
  'vue': 'siVuedotjs',
  'vue.js': 'siVuedotjs',
  'svelte': 'siSvelte',
  'rust': 'siRust',
  'go': 'siGo',
  'graphql': 'siGraphql',
  'redis': 'siRedis',
  'firebase': 'siFirebase',
  'vercel': 'siVercel',
  'vite': 'siVite',
};

const LINE_ICON_FALLBACKS = {
  linkedin: `
    <rect x="3" y="3" width="18" height="18" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <line x1="7.5" y1="10.5" x2="7.5" y2="16.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <circle cx="7.5" cy="7.5" r="1" fill="currentColor"/>
    <path d="M11.5 16.5v-3.5a2.2 2.2 0 0 1 4.4 0v3.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
    <line x1="11.5" y1="10.5" x2="11.5" y2="16.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  `,
  email: `
    <rect x="2.5" y="4.5" width="19" height="15" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <path d="M3.5 6l8.5 6.5L20.5 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  default: `
    <rect x="4" y="4" width="16" height="16" rx="3" fill="none" stroke="currentColor" stroke-width="1.8"/>
    <rect x="9" y="9" width="6" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.6"/>
  `,
};

export function renderIconSvg(name, { x = 0, y = 0, size = 24, color = 'currentColor' } = {}) {
  const normalized = String(name || '').trim().toLowerCase();
  const key = NAME_TO_KEY[normalized];
  const icon = key ? simpleIcons[key] : null;
  const scale = size / 24;

  if (icon?.path) {
    return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})"><path d="${icon.path}" fill="${color}"/></g>`;
  }

  const fallback = LINE_ICON_FALLBACKS[normalized] || LINE_ICON_FALLBACKS.default;
  const coloredFallback = fallback.replaceAll('currentColor', color);
  return `<g transform="translate(${x}, ${y}) scale(${scale.toFixed(4)})">${coloredFallback}</g>`;
}
