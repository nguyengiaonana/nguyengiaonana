import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { THEMES, escapeXml, wrapSvg, sampleBadge } from './lib/theme.mjs';
import { loadFonts, buildSubsetFontCss } from './lib/fonts.mjs';
import { renderIconSvg } from './lib/icons.mjs';
import { textToPixelGrid } from './lib/pixelfont.mjs';
import { getSampleGithubData } from './lib/sampleData.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const configPath = path.join(__dirname, 'config.json');
const dataPath = path.join(__dirname, 'data', 'github.json');
const cardsDir = path.join(__dirname, 'cards');
const fontsDir = path.join(__dirname, 'fonts');

function deterministicHash(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 7);
}

function seededLevel(r, c, max = 4) {
  const n = Math.sin((r + 1) * 12.9898 + (c + 1) * 78.233) * 43758.5453;
  const frac = n - Math.floor(n);
  return Math.floor(frac * (max + 1));
}

async function extractPortraitGrid(photoRelPath) {
  const fullPath = path.resolve(rootDir, photoRelPath);
  const size = 80;
  try {
    const { data, info } = await sharp(fullPath)
      .resize(size, size, { fit: 'cover', position: 'attention', kernel: 'lanczos3' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    let minFg = 255;
    let maxFg = 0;
    for (let i = 0; i < info.width * info.height; i++) {
      if (data[i] < minFg) minFg = data[i];
      if (data[i] > maxFg) maxFg = data[i];
    }

    const span = Math.max(1, maxFg - minFg);
    const grid = [];
    for (let r = 0; r < size; r++) {
      const row = [];
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        const norm = (data[idx] - minFg) / span; // 0 (darkest) .. 1 (brightest)
        // Map to 0..15 for smooth 16-shade grayscale
        const shade = Math.min(15, Math.max(0, Math.round(norm * 15)));
        row.push(shade);
      }
      grid.push(row);
    }
    return grid;
  } catch {
    const grid = [];
    for (let r = 0; r < size; r++) {
      const row = [];
      for (let c = 0; c < size; c++) {
        const dx = (c - 39.5) / 26;
        const dy = (r - 34) / 28;
        const inHead = dx * dx + dy * dy <= 1;
        const sdx = (c - 39.5) / 36;
        const sdy = (r - 78) / 26;
        const inShoulders = sdx * sdx + sdy * sdy <= 1;
        row.push(inHead || inShoulders ? ((r + c) % 16) : 15);
      }
      grid.push(row);
    }
    return grid;
  }
}

async function renderHeaderCard(config, portraitGrid, theme) {
  const width = 1280;
  const height = 420;
  const shortName = String(config.shortName || config.username).toUpperCase().slice(0, 8);
  const role = config.role || '';
  const location = config.location || '';
  const handleText = `@${config.username}`;

  const textForSubset = `${shortName}${role}${location}${handleText}•`;
  const fontCss = await buildSubsetFontCss(textForSubset);

  const pSizeGrid = portraitGrid.length;
  const pOriginX = 44;
  const pOriginY = 30;
  const pCell = 360 / pSizeGrid;
  const pGap = 0.4;
  const pSq = +(pCell - pGap).toFixed(2);

  let portraitSvg = '';
  for (let r = 0; r < pSizeGrid; r++) {
    for (let c = 0; c < pSizeGrid; c++) {
      const shade16 = portraitGrid[r][c]; // 0 (darkest) .. 15 (brightest)
      const x = (pOriginX + c * pCell).toFixed(1);
      const y = (pOriginY + r * pCell).toFixed(1);
      // Map 0..15 to clean monochrome gray levels
      const v = theme.mode === 'light'
        ? Math.round(18 + (shade16 / 15) * (244 - 18))
        : Math.round(22 + (shade16 / 15) * (248 - 22));
      const fill = `#${v.toString(16).padStart(2, '0').repeat(3)}`;
      portraitSvg += `<rect x="${x}" y="${y}" width="${pSq}" height="${pSq}" rx="0.8" fill="${fill}"/>`;
    }
  }

  // LED Billboard Marquee for shortName
  const ledText = `${shortName}   `;
  const { grid: textGrid, rows: tRows, cols: tCols } = textToPixelGrid(ledText, 0, 2);
  const gridOriginX = 452;
  const gridOriginY = 48;
  const boardCols = 39;
  const boardRows = tRows; // 11 rows
  const cell = 19.5;
  const sqSize = 15.8;
  const boardW = +(boardCols * cell).toFixed(1);
  const boardH = +(boardRows * cell).toFixed(1);
  const loopW = +(tCols * cell).toFixed(1);
  const frameX = gridOriginX - 6;
  const frameY = gridOriginY - 6;
  const frameW = +(boardW + 8).toFixed(1);
  const frameH = +(boardH + 8).toFixed(1);
  const ledPerim = Math.round(2 * (frameW - 16) + 2 * (frameH - 16) + 2 * Math.PI * 8);
  const segStep = Math.round(ledPerim / 3);
  const barLen = 260;
  const gapLen = segStep - barLen;

  // Static LED matrix background grid
  let ledBgSvg = '';
  for (let r = 0; r < boardRows; r++) {
    for (let c = 0; c < boardCols; c++) {
      const x = (gridOriginX + c * cell).toFixed(1);
      const y = (gridOriginY + r * cell).toFixed(1);
      ledBgSvg += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.squares[0]}" opacity="0.55"/>`;
    }
  }

  // Scrolling lit LED pixels (two copies for seamless loop)
  let ledLitSvg = '';
  for (let copy = 0; copy < 2; copy++) {
    const offsetX = copy * loopW;
    for (let r = 0; r < tRows; r++) {
      for (let c = 0; c < tCols; c++) {
        if (!textGrid[r][c]) continue;
        const x = (gridOriginX + offsetX + c * cell).toFixed(1);
        const y = (gridOriginY + r * cell).toFixed(1);
        ledLitSvg += `<rect x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${theme.accent}"/>`;
      }
    }
  }

  const extraCss = `
    @keyframes ledScroll {
      0% { transform: translateX(0px); }
      100% { transform: translateX(-${loopW}px); }
    }
    @keyframes ledBorderChase {
      0% { stroke-dashoffset: 0; }
      100% { stroke-dashoffset: -${segStep * 3}; }
    }
    .led-track {
      animation: ledScroll 9s linear infinite;
    }
    .led-border-chase {
      animation: ledBorderChase 5.5s linear infinite;
    }
    @media (prefers-reduced-motion: reduce) {
      .led-track, .led-border-chase { animation: none !important; }
    }
  `;

  const infoY = gridOriginY + boardH + 46;
  const body = `
    <defs>
      <clipPath id="ledClip">
        <rect x="${gridOriginX}" y="${gridOriginY}" width="${boardW}" height="${boardH}" rx="4"/>
      </clipPath>
    </defs>
    <g>${portraitSvg}</g>
    <rect x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" rx="8" fill="none" stroke="${theme.border}" stroke-width="1.2"/>
    <rect class="led-border-chase" x="${frameX}" y="${frameY}" width="${frameW}" height="${frameH}" rx="8" fill="none" stroke="${theme.accent}" stroke-width="2" stroke-dasharray="${barLen} ${gapLen}"/>
    <g>${ledBgSvg}</g>
    <g clip-path="url(#ledClip)">
      <g class="led-track">${ledLitSvg}</g>
    </g>
    <g>
      <text x="${gridOriginX}" y="${infoY}" font-size="22" font-weight="700" class="text-main">${escapeXml(role)}</text>
      <text x="${gridOriginX}" y="${infoY + 38}" font-size="16" font-weight="400" class="text-sec">${escapeXml(location)}  •  ${escapeXml(handleText)}</text>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: `${shortName} — ${role}`,
  });
}

async function renderAboutCard(config, theme) {
  const width = 1280;
  const height = 310;
  const commits = (config.about || []).slice(0, 4);

  let textPool = '$ git log --graph --oneline(HEAD -> main)';
  const rows = commits.map((item, i) => {
    const hash = deterministicHash(`${item.message}|${item.date}|${i}`);
    const headTag = i === 0 ? ' (HEAD -> main)' : '';
    textPool += `${hash}${headTag}${item.message}${item.date}`;
    return { ...item, hash, headTag };
  });

  const fontCss = await buildSubsetFontCss(textPool);

  const startX = 48;
  const startY = 46;
  const lineX = startX + 16;
  const rowStartY = 98;
  const rowStep = 52;
  const totalLineLen = Math.max(40, (rows.length - 1) * rowStep);

  let commitsSvg = `
    <line x1="${lineX}" y1="${rowStartY}" x2="${lineX}" y2="${rowStartY + totalLineLen}"
      stroke="${theme.border}" stroke-width="3"/>
  `;

  const extraCss = `
    @keyframes headPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.45; }
    }
    @media (prefers-reduced-motion: reduce) {
      .head-dot { animation: none !important; }
    }
  `;

  rows.forEach((row, i) => {
    const y = rowStartY + i * rowStep;
    const nodeColor = i === 0 ? theme.accent : theme.squares[2];
    const dotClass = i === 0 ? ' class="head-dot" style="animation:headPulse 2.8s ease-in-out infinite"' : '';
    const headSvg = row.headTag
      ? `<tspan fill="${theme.accent}" font-weight="700">${escapeXml(row.headTag)}</tspan>`
      : '';

    commitsSvg += `
      <g>
        <rect${dotClass} x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${nodeColor}" stroke="${theme.card}" stroke-width="2"/>
        <text x="${lineX + 26}" y="${y + 5}" font-size="15">
          <tspan fill="${theme.accent}" font-weight="700">${row.hash}</tspan>${headSvg}
          <tspan class="text-main" font-weight="400">  ${escapeXml(row.message)}</tspan>
        </text>
        <text x="${width - 48}" y="${y + 5}" text-anchor="end" font-size="14" class="text-sec">${escapeXml(row.date)}</text>
      </g>
    `;
  });

  const body = `
    <text x="${startX}" y="${startY}" font-size="15" font-weight="700" class="text-sec">$ git log --graph --oneline</text>
    ${commitsSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'About — git log',
  });
}

async function renderStackCard(config, theme) {
  const width = 1280;
  const height = 340;
  const stack = (config.stack || []).slice(0, 16);
  const textPool = `TECH STACK${stack.join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const extraCss = `
    @keyframes stackGlow {
      0%, 60%, 100% { stroke-opacity: 0; fill-opacity: 0; }
      20% { stroke-opacity: 0.9; fill-opacity: 0.08; }
    }
    @media (prefers-reduced-motion: reduce) {
      .stack-hi { animation: none !important; stroke-opacity: 0 !important; fill-opacity: 0 !important; }
    }
  `;

  const padX = 48;
  const startY = 74;
  const cols = 8;
  const gap = 14;
  const tileW = Math.floor((width - padX * 2 - gap * (cols - 1)) / cols);
  const tileH = 108;

  let tilesSvg = '';
  stack.forEach((tool, idx) => {
    const row = Math.floor(idx / cols);
    const col = idx % cols;
    const x = padX + col * (tileW + gap);
    const y = startY + row * (tileH + gap);
    const iconSize = 34;
    const iconX = x + (tileW - iconSize) / 2;
    const iconY = y + 20;
    const delay = ((row + col) * 0.25).toFixed(2);

    tilesSvg += `
      <g>
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="8" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
        <rect class="stack-hi" x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="8" fill="${theme.accent}" fill-opacity="0" stroke="${theme.accent}" stroke-width="1.6" stroke-opacity="0" style="animation:stackGlow 4.5s ${delay}s ease-in-out infinite"/>
        ${renderIconSvg(tool, { x: iconX, y: iconY, size: iconSize, color: theme.text })}
        <text x="${x + tileW / 2}" y="${y + tileH - 18}" text-anchor="middle" font-size="12" font-weight="700" class="text-main">${escapeXml(tool)}</text>
      </g>
    `;
  });

  const body = `
    <text x="${padX}" y="46" font-size="16" font-weight="700" class="text-sec">TECH STACK</text>
    ${tilesSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'Tech Stack',
  });
}

async function renderStatsCard(githubData, theme) {
  const width = 630;
  const height = 380;
  const s = githubData.stats;
  const metrics = [
    { label: 'Commits', value: s.commits },
    { label: 'PRs', value: s.pullRequests },
    { label: 'Issues', value: s.issues },
    { label: 'Stars', value: s.stars },
    { label: 'Repos', value: s.repos },
  ];

  const textPool = `GITHUB STATS${githubData.isSample ? 'Sample data' : ''}${metrics.map((m) => `${m.label}${m.value}`).join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const maxBlocks = 10;
  const logValues = metrics.map((m) => Math.log10(Math.max(0, m.value) + 1));
  const maxLog = Math.max(1, ...logValues);

  const padX = 48;
  const baseY = 316;
  const blockW = 64;
  const blockH = 18;
  const blockGap = 4;
  const colStep = (width - padX * 2 - blockW) / (metrics.length - 1);

  const extraCss = `
    @keyframes towerScan {
      0%, 60%, 100% { opacity: 1; }
      25% { opacity: 0.45; }
    }
    @media (prefers-reduced-motion: reduce) {
      .stat-blk { animation: none !important; opacity: 1 !important; }
    }
  `;

  let towersSvg = '';
  metrics.forEach((m, colIdx) => {
    const x = Math.round(padX + colIdx * colStep);
    const blocks = m.value === 0 ? 1 : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks)));

    for (let b = 0; b < blocks; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const delay = (colIdx * 0.3 + b * 0.14).toFixed(2);
      towersSvg += `<rect class="stat-blk" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[shadeIdx]}" style="animation:towerScan 3.6s ${delay}s ease-in-out infinite"/>`;
    }

    const topY = baseY - blocks * (blockH + blockGap) - 10;
    towersSvg += `
      <text x="${x + blockW / 2}" y="${topY}" text-anchor="middle" font-size="16" font-weight="700" class="text-main">${m.value}</text>
      <text x="${x + blockW / 2}" y="${baseY + 24}" text-anchor="middle" font-size="13" font-weight="700" class="text-sec">${escapeXml(m.label)}</text>
    `;
  });

  const body = `
    <text x="36" y="44" font-size="16" font-weight="700" class="text-sec">GITHUB STATS</text>
    ${githubData.isSample ? sampleBadge(theme, width - 128, 24) : ''}
    ${towersSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'GitHub Stats',
  });
}

async function renderLanguagesCard(githubData, theme) {
  const width = 630;
  const height = 380;

  const rawLangs = githubData.languages?.length
    ? githubData.languages
    : [{ name: 'None', percent: 100 }];

  const topLangs = rawLangs.slice(0, 4);
  const otherPct = rawLangs.slice(4).reduce((sum, l) => sum + l.percent, 0);
  if (otherPct > 0.5) {
    topLangs.push({ name: 'Other', percent: otherPct });
  }

  const totalPct = topLangs.reduce((s, l) => s + l.percent, 0) || 100;
  const allocations = topLangs.map((l) => {
    const exact = (l.percent / totalPct) * 100;
    return { ...l, count: Math.floor(exact), rem: exact - Math.floor(exact) };
  });
  let assigned = allocations.reduce((s, a) => s + a.count, 0);
  const byRem = [...allocations].sort((a, b) => b.rem - a.rem);
  for (let i = 0; assigned < 100 && i < byRem.length; i++) {
    byRem[i].count += 1;
    assigned += 1;
  }

  const palette = theme.mode === 'light'
    ? ['#111111', '#404040', '#737373', '#A3A3A3', '#D4D4D4']
    : ['#FAFAFA', '#BFBFBF', '#858585', '#525252', '#333333'];

  const squares100 = [];
  allocations.forEach((a, idx) => {
    const color = palette[idx % palette.length];
    for (let k = 0; k < a.count; k++) {
      squares100.push(color);
    }
  });

  const textPool = `LANGUAGES (1% / SQUARE)${githubData.isSample ? 'Sample data' : ''}${allocations.map((a) => `${a.name}${a.count}%`).join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const extraCss = `
    @keyframes langRipple {
      0%, 65%, 100% { opacity: 1; transform: scale(1); }
      25% { opacity: 0.48; transform: scale(0.86); }
    }
    @media (prefers-reduced-motion: reduce) {
      .lang-sq { animation: none !important; opacity: 1 !important; transform: none !important; }
    }
  `;

  const gridX = 40;
  const gridY = 82;
  const cell = 25;
  const sq = 21;

  let gridSvg = '';
  for (let i = 0; i < 100; i++) {
    const r = Math.floor(i / 10);
    const c = i % 10;
    const x = gridX + c * cell;
    const y = gridY + r * cell;
    const delay = ((r + c) * 0.14).toFixed(2);
    gridSvg += `<rect class="lang-sq" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.5" fill="${squares100[i] || theme.squares[0]}" style="transform-box:fill-box;transform-origin:center;animation:langRipple 4.2s ${delay}s ease-in-out infinite"/>`;
  }

  let legendSvg = '';
  const legX = 324;
  const legY = 104;
  allocations.forEach((a, idx) => {
    const y = legY + idx * 46;
    const color = palette[idx % palette.length];
    legendSvg += `
      <rect x="${legX}" y="${y - 13}" width="16" height="16" rx="3" fill="${color}"/>
      <text x="${legX + 26}" y="${y}" font-size="15" font-weight="700" class="text-main">${escapeXml(a.name)}</text>
      <text x="${width - 40}" y="${y}" text-anchor="end" font-size="15" font-weight="400" class="text-sec">${a.count}%</text>
    `;
  });

  const body = `
    <text x="36" y="44" font-size="16" font-weight="700" class="text-sec">LANGUAGES (1% / SQUARE)</text>
    ${githubData.isSample ? sampleBadge(theme, width - 128, 24) : ''}
    ${gridSvg}
    ${legendSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'Languages',
  });
}

function computeStreaks(weeks) {
  const days = [];
  for (const w of weeks || []) {
    for (const d of w.contributionDays || []) {
      days.push(d);
    }
  }
  days.sort((a, b) => a.date.localeCompare(b.date));

  let longest = { count: 0, start: '', end: '', dates: new Set() };
  let curRun = { count: 0, start: '', end: '', dates: [] };

  for (const d of days) {
    if ((d.contributionCount || 0) > 0) {
      if (curRun.count === 0) curRun.start = d.date;
      curRun.end = d.date;
      curRun.count += 1;
      curRun.dates.push(d.date);
      if (curRun.count > longest.count) {
        longest = {
          count: curRun.count,
          start: curRun.start,
          end: curRun.end,
          dates: new Set(curRun.dates),
        };
      }
    } else {
      curRun = { count: 0, start: '', end: '', dates: [] };
    }
  }

  let current = { count: 0, start: '', end: '' };
  let idx = days.length - 1;
  if (idx >= 0 && (days[idx].contributionCount || 0) === 0) {
    idx -= 1;
  }
  while (idx >= 0 && (days[idx].contributionCount || 0) > 0) {
    if (current.count === 0) current.end = days[idx].date;
    current.start = days[idx].date;
    current.count += 1;
    idx -= 1;
  }

  return { longest, current };
}

async function renderStreakCard(githubData, theme) {
  const width = 1280;
  const height = 340;
  const weeks = (githubData.calendar?.weeks || []).slice(-52);
  const total = githubData.calendar?.totalContributions || 0;
  const { longest, current } = computeStreaks(weeks);

  const curUnit = current.count === 1 ? 'day' : 'days';
  const longUnit = longest.count === 1 ? 'day' : 'days';
  const longestDatesText = longest.count ? `${longest.start} -> ${longest.end}` : 'No streak yet';
  const currentDatesText = current.count ? `${current.start} -> ${current.end}` : 'No active streak';
  const textPool = `CONTRIBUTION STREAKTOTAL CONTRIBUTIONSURRENT STREAKLONGEST STREAK${total}${current.count} ${curUnit}${longest.count} ${longUnit}${longestDatesText}${currentDatesText}${githubData.isSample ? 'Sample data' : ''}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const graphX = 44;
  const graphY = 82;
  const cell = 15;
  const sq = 12;

  const maxCount = Math.max(
    1,
    ...weeks.flatMap((w) => (w.contributionDays || []).map((d) => d.contributionCount || 0))
  );

  const extraCss = `
    @keyframes calmPulse {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.55; }
    }
    @keyframes dinoMove {
      0% { transform: translate(44px, 226px); }
      48% { transform: translate(760px, 226px); }
      50% { transform: translate(760px, 226px); }
      98% { transform: translate(44px, 226px); }
      100% { transform: translate(44px, 226px); }
    }
    @keyframes dinoFlip {
      0% { transform: scaleX(1); }
      49% { transform: scaleX(-1); }
      99% { transform: scaleX(1); }
      100% { transform: scaleX(1); }
    }
    @keyframes dinoBounce {
      0%, 100% { transform: translateY(0px); }
      50% { transform: translateY(-3px); }
    }
    @keyframes legFrameA {
      0%, 49.9% { opacity: 1; }
      50%, 100% { opacity: 0; }
    }
    @keyframes legFrameB {
      0%, 49.9% { opacity: 0; }
      50%, 100% { opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      .streak-sq, .dino-x, .dino-flip, .dino-bounce, .dino-legs-a, .dino-legs-b { animation: none !important; }
      .dino-x { transform: translate(44px, 226px) !important; }
      .dino-legs-b { opacity: 0 !important; }
    }
  `;

  let calSvg = '';
  weeks.forEach((week, wIdx) => {
    (week.contributionDays || []).forEach((day, dIdx) => {
      const x = graphX + wIdx * cell;
      const y = graphY + dIdx * cell;
      const count = day.contributionCount || 0;
      const level = count === 0 ? 0 : Math.min(4, Math.ceil((count / maxCount) * 4));
      const isLongest = longest.dates.has(day.date);
      const fill = isLongest ? theme.accent : theme.squares[level];
      const anim = isLongest ? ` class="streak-sq" style="animation:calmPulse 3.5s ${(dIdx * 0.15).toFixed(2)}s ease-in-out infinite"` : '';
      calSvg += `<rect${anim} x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}"/>`;
    });
  });

  // Pixel Dino (10 cols x 12 rows, rows 0..9 upper body, rows 10..11 animated legs)
  const dinoRowsUpper = [
    '.....#####',
    '.....#E###',
    '.....#####',
    '.....###..',
    '#....####.',
    '#...#####.',
    '##.##YY##.',
    '####YYY#..',
    '.#######..',
    '..#####...',
  ];
  const dCell = 6;
  const dSq = 5;
  const dinoBodyColor = theme.mode === 'light' ? '#171717' : '#F5F5F5';
  const dinoBellyColor = theme.mode === 'light' ? '#737373' : '#8C8C8C';
  const dinoEyeColor = theme.card;

  const drawDinoPixels = (rows, rowOffset = 0) => {
    let out = '';
    rows.forEach((rowStr, rIdx) => {
      for (let c = 0; c < rowStr.length; c++) {
        const ch = rowStr[c];
        if (ch === '.') continue;
        const fill = ch === 'E' ? dinoEyeColor : ch === 'Y' ? dinoBellyColor : dinoBodyColor;
        const x = c * dCell;
        const y = (rIdx + rowOffset) * dCell;
        out += `<rect x="${x}" y="${y}" width="${dSq}" height="${dSq}" rx="1" fill="${fill}"/>`;
      }
    });
    return out;
  };

  const dinoUpperSvg = drawDinoPixels(dinoRowsUpper, 0);
  const dinoLegsASvg = drawDinoPixels(['..##.##...', '..#.......'], 10);
  const dinoLegsBSvg = drawDinoPixels(['..##.##...', '......#...'], 10);

  let groundSvg = '';
  for (let gx = graphX; gx <= 812; gx += 12) {
    const shade = ((gx / 12) % 3 === 0) ? theme.squares[2] : theme.squares[1];
    groundSvg += `<rect x="${gx}" y="300" width="6" height="4" rx="1" fill="${shade}" opacity="0.55"/>`;
  }

  const dinoSvg = `
    ${groundSvg}
    <g class="dino-x" style="transform:translate(44px,226px);animation:dinoMove 12s linear infinite">
      <g class="dino-flip" style="transform-origin:30px 36px;animation:dinoFlip 12s steps(1,end) infinite">
        <g class="dino-bounce" style="animation:dinoBounce 0.34s steps(1,end) infinite">
          ${dinoUpperSvg}
          <g class="dino-legs-a" style="opacity:1;animation:legFrameA 0.34s steps(1,end) infinite">${dinoLegsASvg}</g>
          <g class="dino-legs-b" style="opacity:0;animation:legFrameB 0.34s steps(1,end) infinite">${dinoLegsBSvg}</g>
        </g>
      </g>
    </g>
  `;

  const statX = 856;
  const statsSvg = `
    <g transform="translate(${statX}, 84)">
      <text x="0" y="0" font-size="13" font-weight="700" class="text-sec">TOTAL CONTRIBUTIONS</text>
      <text x="0" y="34" font-size="30" font-weight="700" class="text-main">${total}</text>

      <text x="0" y="84" font-size="13" font-weight="700" class="text-sec">CURRENT STREAK</text>
      <text x="0" y="114" font-size="24" font-weight="700" fill="${theme.accent}">${current.count} ${curUnit}</text>
      <text x="0" y="136" font-size="12" class="text-sec">${escapeXml(currentDatesText)}</text>

      <text x="0" y="182" font-size="13" font-weight="700" class="text-sec">LONGEST STREAK</text>
      <text x="0" y="212" font-size="24" font-weight="700" fill="${theme.accentBright}">${longest.count} ${longUnit}</text>
      <text x="0" y="234" font-size="12" class="text-sec">${escapeXml(longestDatesText)}</text>
    </g>
  `;

  const body = `
    <text x="44" y="46" font-size="16" font-weight="700" class="text-sec">CONTRIBUTION STREAK</text>
    ${githubData.isSample ? sampleBadge(theme, width - 136, 26) : ''}
    ${calSvg}
    ${dinoSvg}
    ${statsSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'Contribution Streak',
  });
}

async function renderProjectsHeadingCard(theme) {
  const width = 1280;
  const height = 84;
  const title = 'FEATURED PROJECTS';
  const fontCss = await buildSubsetFontCss(title);
  const perim = 2 * ((width - 2) + (height - 2)) - 20;

  const extraCss = `
    @keyframes headWave {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.35; }
    }
    @keyframes headBorderChase {
      0% { stroke-dashoffset: 0; }
      100% { stroke-dashoffset: -${perim}; }
    }
    @media (prefers-reduced-motion: reduce) {
      .head-sq, .border-chase { animation: none !important; }
    }
  `;

  let squaresSvg = '';
  for (let i = 0; i < 6; i++) {
    const x = 44 + i * 18;
    const delay = (i * 0.2).toFixed(2);
    squaresSvg += `<rect class="head-sq" x="${x}" y="35" width="13" height="13" rx="2.5" fill="${theme.squares[Math.min(4, i % 5)]}" style="animation:headWave 2.6s ${delay}s ease-in-out infinite"/>`;
  }

  const body = `
    <rect class="border-chase" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12" ry="12" fill="none" stroke="${theme.accent}" stroke-width="1.8" stroke-opacity="0.7" stroke-dasharray="180 ${perim - 180}" style="animation:headBorderChase 7s linear infinite"/>
    ${squaresSvg}
    <text x="166" y="48" font-size="18" font-weight="700" class="text-main">${title}</text>
  `;

  return wrapSvg({ width, height, theme, fontCss, extraCss, body, title: 'Featured Projects' });
}

async function renderProjectCard(project, index, theme) {
  const width = 630;
  const height = 220;
  const tags = (project.tags || []).slice(0, 3);
  const textPool = `${project.name}${project.description}${project.language}${tags.join('')}->`;
  const fontCss = await buildSubsetFontCss(textPool);
  const perim = 2 * ((width - 2) + (height - 2)) - 20;

  const extraCss = `
    @keyframes projWave {
      0%, 100% { opacity: 1; }
      50% { opacity: 0.3; }
    }
    @keyframes comet8 {
      0% { opacity: 1; }
      12.5% { opacity: 0.68; }
      25% { opacity: 0.38; }
      37.5% { opacity: 0.16; }
      50%, 92% { opacity: 0.05; }
      100% { opacity: 1; }
    }
    @keyframes projBorderChase {
      0% { stroke-dashoffset: 0; }
      100% { stroke-dashoffset: -${perim}; }
    }
    @media (prefers-reduced-motion: reduce) {
      .proj-sq, .comet-sq, .border-chase { animation: none !important; opacity: 1 !important; }
    }
  `;

  const words = String(project.description || '').split(' ');
  let line1 = '';
  let line2 = '';
  for (const w of words) {
    if ((line1 + ' ' + w).trim().length <= 54) {
      line1 = (line1 + ' ' + w).trim();
    } else {
      line2 = (line2 + ' ' + w).trim();
    }
  }
  if (line2.length > 54) line2 = line2.slice(0, 51) + '...';

  // 8 squares perimeter clockwise: top row L->R, bottom row R->L
  const loopOrder = [
    [0, 0], [0, 1], [0, 2], [0, 3],
    [1, 3], [1, 2], [1, 1], [1, 0],
  ];
  let decoSvg = '';
  loopOrder.forEach(([r, c], k) => {
    const x = width - 104 + c * 16;
    const y = 28 + r * 16;
    const delay = (-(((8 - k) % 8) * 0.25 + index * 0.35)).toFixed(2);
    decoSvg += `<rect x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${theme.squares[0]}"/>`;
    decoSvg += `<rect class="comet-sq" x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${theme.accent}" style="animation:comet8 2s ${delay}s linear infinite"/>`;
  });

  let tagsSvg = '';
  let tagX = 36;
  tags.forEach((tag) => {
    const pillW = tag.length * 8 + 20;
    tagsSvg += `
      <g>
        <rect x="${tagX}" y="162" width="${pillW}" height="26" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <text x="${tagX + pillW / 2}" y="179" text-anchor="middle" font-size="12" class="text-sec">${escapeXml(tag)}</text>
      </g>
    `;
    tagX += pillW + 10;
  });

  const chaseDelay = (index * -1.5).toFixed(1);
  const body = `
    <rect class="border-chase" x="1" y="1" width="${width - 2}" height="${height - 2}" rx="12" ry="12" fill="none" stroke="${theme.accent}" stroke-width="1.8" stroke-opacity="0.7" stroke-dasharray="140 ${perim - 140}" style="animation:projBorderChase 6s ${chaseDelay}s linear infinite"/>
    ${decoSvg}
    <text x="36" y="50" font-size="22" font-weight="700" class="text-main">${escapeXml(project.name)}</text>
    <text x="36" y="88" font-size="14" class="text-sec">${escapeXml(line1)}</text>
    ${line2 ? `<text x="36" y="110" font-size="14" class="text-sec">${escapeXml(line2)}</text>` : ''}
    <rect class="proj-sq" x="36" y="134" width="10" height="10" rx="2.5" fill="${theme.accent}" style="animation:projWave 3s 0.2s ease-in-out infinite"/>
    <text x="54" y="143" font-size="13" font-weight="700" class="text-main">${escapeXml(project.language || 'Code')}</text>
    ${tagsSvg}
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: project.name,
  });
}

async function renderLinkCard(link, theme) {
  const width = 296;
  const height = 108;
  const handle = String(link.handle || '');
  const textPool = `${link.label}${handle}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const handleSize = handle.length > 22 ? 10 : handle.length > 16 ? 11.5 : 13;
  const body = `
    <g>
      <rect x="18" y="26" width="56" height="56" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
      ${renderIconSvg(link.icon || link.label, { x: 32, y: 40, size: 28, color: theme.accent })}
      <text x="88" y="48" font-size="17" font-weight="700" class="text-main">${escapeXml(link.label)}</text>
      <text x="88" y="71" font-size="${handleSize}" class="text-sec">${escapeXml(handle)}</text>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    body,
    title: `${link.label} (${handle})`,
  });
}

async function renderFooterCard(theme) {
  const width = 1280;
  const height = 104;
  const cmd = '$ git push origin main';
  const status = 'Everything up-to-date';
  const fontCss = await buildSubsetFontCss(`${cmd}${status}`);

  const extraCss = `
    @keyframes barWave {
      0%, 100% { fill: var(--base-fill); }
      50% { fill: ${theme.accent}; }
    }
    @media (prefers-reduced-motion: reduce) {
      .bar-sq { animation: none !important; }
    }
  `;

  const barCount = 28;
  const barX = 360;
  const barY = 44;
  let barSvg = '';
  for (let i = 0; i < barCount; i++) {
    const x = barX + i * 20;
    const shade = theme.squares[Math.min(4, 1 + Math.floor((i / barCount) * 4))];
    const delay = (i * 0.1).toFixed(2);
    barSvg += `<rect class="bar-sq" x="${x}" y="${barY}" width="14" height="14" rx="3" fill="${shade}" style="--base-fill:${shade};animation:barWave 3.6s ${delay}s ease-in-out infinite"/>`;
  }

  const body = `
    <text x="44" y="57" font-size="16" font-weight="700" class="text-main">${cmd}</text>
    ${barSvg}
    <text x="${width - 44}" y="57" text-anchor="end" font-size="16" font-weight="700" fill="${theme.accent}">${status}</text>
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: 'git push origin main — Everything up-to-date',
  });
}

function pictureTag(name, alt, widthAttr, hashes) {
  const darkHash = hashes.get(`${name}-dark.svg`) || '';
  const lightHash = hashes.get(`${name}-light.svg`) || '';
  const darkQ = darkHash ? `?v=${darkHash}` : '';
  const lightQ = lightHash ? `?v=${lightHash}` : '';
  return `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg${darkQ}" /><source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg${lightQ}" /><img alt="${escapeXml(alt)}" src="profile/cards/${name}-light.svg${lightQ}" width="${widthAttr}" /></picture>`;
}

function buildReadme(config, hashes) {
  const projects = (config.projects || []).slice(0, 4);
  const links = config.links || [];
  const linkWidth = links.length >= 5 ? '19%' : '23%';

  const projectLinks = projects.map(
    (p, i) => `<a href="${escapeXml(p.url)}">${pictureTag(`project-${i}`, `${p.name} — ${p.description}`, '49%', hashes)}</a>`
  );

  const linkButtons = links.map(
    (l, i) => `<a href="${escapeXml(l.url)}">${pictureTag(`link-${i}`, `${l.label}: ${l.handle}`, linkWidth, hashes)}</a>`
  );

  return `<p align="center">${pictureTag('header', `${config.shortName} — ${config.role}`, '100%', hashes)}</p>
<p align="center">${pictureTag('about', 'About — git log', '100%', hashes)}</p>
<p align="center">${pictureTag('stack', 'Tech Stack', '100%', hashes)}</p>
<p align="center">${pictureTag('stats', 'GitHub Stats', '49%', hashes)} ${pictureTag('languages', 'Languages', '49%', hashes)}</p>
<p align="center">${pictureTag('streak', 'Contribution Streak', '100%', hashes)}</p>
<p align="center">${pictureTag('projects-heading', 'Featured Projects', '100%', hashes)}</p>
<p align="center">${projectLinks[0] || ''} ${projectLinks[1] || ''}</p>
<p align="center">${projectLinks[2] || ''} ${projectLinks[3] || ''}</p>
<p align="center">${linkButtons.join(' ')}</p>
<p align="center">${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%', hashes)}</p>
`;
}

async function main() {
  const config = JSON.parse(await fs.readFile(configPath, 'utf8'));
  await loadFonts(fontsDir);

  let githubData;
  try {
    const raw = await fs.readFile(dataPath, 'utf8');
    githubData = { ...JSON.parse(raw), isSample: false };
    console.log('Loaded real GitHub data from profile/data/github.json');
  } catch {
    githubData = getSampleGithubData(config.username);
    console.log('No profile/data/github.json found; using sample data.');
  }

  const portraitGrid = await extractPortraitGrid(config.photo || 'profile/photo.png');
  await fs.mkdir(cardsDir, { recursive: true });

  // Clean old link-*.svg files in case link count changed
  const existing = await fs.readdir(cardsDir);
  for (const f of existing) {
    if (f.startsWith('link-') && f.endsWith('.svg')) {
      await fs.unlink(path.join(cardsDir, f));
    }
  }

  const hashes = new Map();
  const writePair = async (baseName, renderFn) => {
    for (const mode of ['light', 'dark']) {
      const fileName = `${baseName}-${mode}.svg`;
      const svg = await renderFn(THEMES[mode]);
      hashes.set(fileName, deterministicHash(svg));
      await fs.writeFile(path.join(cardsDir, fileName), svg, 'utf8');
    }
  };

  await writePair('header', (t) => renderHeaderCard(config, portraitGrid, t));
  await writePair('about', (t) => renderAboutCard(config, t));
  await writePair('stack', (t) => renderStackCard(config, t));
  await writePair('stats', (t) => renderStatsCard(githubData, t));
  await writePair('languages', (t) => renderLanguagesCard(githubData, t));
  await writePair('streak', (t) => renderStreakCard(githubData, t));
  await writePair('projects-heading', (t) => renderProjectsHeadingCard(t));

  const projects = (config.projects || []).slice(0, 4);
  for (let i = 0; i < projects.length; i++) {
    await writePair(`project-${i}`, (t) => renderProjectCard(projects[i], i, t));
  }

  const links = config.links || [];
  for (let i = 0; i < links.length; i++) {
    await writePair(`link-${i}`, (t) => renderLinkCard(links[i], t));
  }

  await writePair('footer', (t) => renderFooterCard(t));

  const readme = buildReadme(config, hashes);
  await fs.writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');
  console.log('Rendered all SVG cards into profile/cards/ and updated README.md.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
