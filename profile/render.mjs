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

const CYCLE_SEC = 12;

function deterministicHash(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 7);
}

function seededLevel(r, c, max = 4) {
  const n = Math.sin((r + 1) * 12.9898 + (c + 1) * 78.233) * 43758.5453;
  const frac = n - Math.floor(n);
  return Math.floor(frac * (max + 1));
}

function popKeyframes(name = 'sqPop') {
  return `
    @keyframes ${name} {
      0%, 2% { opacity: 0; transform: scale(0.45); }
      14%, 86% { opacity: 1; transform: scale(1); }
      94%, 100% { opacity: 0; transform: scale(0.45); }
    }
  `;
}

async function extractPortraitGrid(photoRelPath) {
  const fullPath = path.resolve(rootDir, photoRelPath);
  try {
    const { data, info } = await sharp(fullPath)
      .resize(40, 40, { fit: 'cover', position: 'attention' })
      .grayscale()
      .raw()
      .toBuffer({ resolveWithObject: true });

    const borderSamples = [];
    for (let i = 0; i < 40; i++) {
      borderSamples.push(data[i]); // top
      borderSamples.push(data[39 * 40 + i]); // bottom
      borderSamples.push(data[i * 40]); // left
      borderSamples.push(data[i * 40 + 39]); // right
    }
    borderSamples.sort((a, b) => a - b);
    const bgMedian = borderSamples[Math.floor(borderSamples.length / 2)];
    const isLightBg = bgMedian > 205;
    const isDarkBg = bgMedian < 40;

    let minFg = 255;
    let maxFg = 0;
    const fgMask = new Uint8Array(info.width * info.height);

    for (let i = 0; i < info.width * info.height; i++) {
      const lum = data[i];
      const isBg =
        (isLightBg && lum >= bgMedian - 18) ||
        (isDarkBg && lum <= bgMedian + 18) ||
        (!isLightBg && !isDarkBg && Math.abs(lum - bgMedian) <= 10);

      if (!isBg) {
        fgMask[i] = 1;
        if (lum < minFg) minFg = lum;
        if (lum > maxFg) maxFg = lum;
      }
    }

    const span = Math.max(1, maxFg - minFg);
    const grid = [];
    for (let r = 0; r < 40; r++) {
      const row = [];
      for (let c = 0; c < 40; c++) {
        const idx = r * 40 + c;
        if (!fgMask[idx]) {
          row.push(-1); // empty background square
        } else {
          const norm = (data[idx] - minFg) / span; // 0 (darkest) .. 1 (brightest)
          const shade = Math.min(6, Math.max(0, Math.round(norm * 6)));
          row.push(shade);
        }
      }
      grid.push(row);
    }
    return grid;
  } catch {
    // Fallback procedural avatar grid if photo missing
    const grid = [];
    for (let r = 0; r < 40; r++) {
      const row = [];
      for (let c = 0; c < 40; c++) {
        const dx = (c - 19.5) / 14;
        const dy = (r - 17) / 15;
        const inHead = dx * dx + dy * dy <= 1;
        const sdx = (c - 19.5) / 20;
        const sdy = (r - 40) / 14;
        const inShoulders = sdx * sdx + sdy * sdy <= 1;
        row.push(inHead || inShoulders ? ((r + c) % 7) : -1);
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

  // Left: 40x40 portrait
  const pOriginX = 44;
  const pOriginY = 30;
  const pCell = 9;
  const pGap = 1.6;
  const pSize = pCell - pGap;

  let portraitSvg = '';
  for (let r = 0; r < 40; r++) {
    for (let c = 0; c < 40; c++) {
      const shade = portraitGrid[r][c];
      const x = (pOriginX + c * pCell).toFixed(1);
      const y = (pOriginY + r * pCell).toFixed(1);
      const delay = (((r + c) / 78) * 1.4).toFixed(2);

      if (shade === -1) {
        portraitSvg += `<rect x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="1.6" fill="${theme.squares[0]}" opacity="0.45"/>`;
      } else {
        // Flip shade index in light mode so dark features get darker shades
        const idx = theme.mode === 'light' ? 6 - shade : shade;
        const fill = theme.portraitShades[idx];
        portraitSvg += `<rect class="anim-pop" x="${x}" y="${y}" width="${pSize}" height="${pSize}" rx="1.6" fill="${fill}" style="transform-box:fill-box;transform-origin:center;animation:sqPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
      }
    }
  }

  // Right: 5x7 pixel font on contribution grid
  const { grid: nameGrid, rows: gRows, cols: gCols } = textToPixelGrid(shortName, 2, 2);
  const gridOriginX = 452;
  const gridOriginY = 48;
  const availW = 780;
  const cell = Math.min(18, Math.floor(availW / gCols));
  const sqSize = +(cell * 0.82).toFixed(1);

  let nameGridSvg = '';
  for (let r = 0; r < gRows; r++) {
    for (let c = 0; c < gCols; c++) {
      const x = (gridOriginX + c * cell).toFixed(1);
      const y = (gridOriginY + r * cell).toFixed(1);
      const isName = nameGrid[r][c];
      const randLvl = seededLevel(r, c, 3);
      const startColor = theme.squares[randLvl];
      const colFrac = c / Math.max(1, gCols - 1);
      const delay = (colFrac * 1.3).toFixed(2);

      if (isName) {
        nameGridSvg += `<rect class="name-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${startColor}" style="--start-fill:${startColor};animation:nameLight ${CYCLE_SEC}s ${delay}s infinite ease-in-out both"/>`;
      } else {
        nameGridSvg += `<rect class="bg-sq" x="${x}" y="${y}" width="${sqSize}" height="${sqSize}" rx="2.5" fill="${startColor}" style="--start-fill:${startColor};animation:bgFade ${CYCLE_SEC}s ${delay}s infinite ease-in-out both"/>`;
      }
    }
  }

  const infoY = gridOriginY + gRows * cell + 46;
  const extraCss = `
    ${popKeyframes('sqPop')}
    @keyframes bgFade {
      0%, 6% { fill: var(--start-fill); opacity: 0.9; }
      20%, 84% { fill: ${theme.squares[0]}; opacity: 0.45; }
      95%, 100% { fill: var(--start-fill); opacity: 0.9; }
    }
    @keyframes nameLight {
      0%, 4% { fill: var(--start-fill); opacity: 0.95; }
      14% { fill: ${theme.accent}; opacity: 1; }
      22% { fill: ${theme.accentBright}; opacity: 1; }
      30%, 84% { fill: ${theme.accent}; opacity: 1; }
      95%, 100% { fill: var(--start-fill); opacity: 0.95; }
    }
    @keyframes textReveal {
      0%, 8% { opacity: 0; transform: translateY(6px); }
      18%, 85% { opacity: 1; transform: translateY(0); }
      94%, 100% { opacity: 0; transform: translateY(6px); }
    }
  `;

  const body = `
    <g>${portraitSvg}</g>
    <g>${nameGridSvg}</g>
    <g class="anim-fade" style="animation:textReveal ${CYCLE_SEC}s 0.4s infinite ease-out both">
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

  const extraCss = `
    @keyframes drawLine {
      0%, 4% { stroke-dashoffset: ${totalLineLen}; }
      24%, 86% { stroke-dashoffset: 0; }
      95%, 100% { stroke-dashoffset: ${totalLineLen}; }
    }
    @keyframes commitRow {
      0%, 4% { opacity: 0; transform: translateX(-8px); }
      16%, 86% { opacity: 1; transform: translateX(0); }
      95%, 100% { opacity: 0; transform: translateX(-8px); }
    }
  `;

  let commitsSvg = `
    <line class="anim-line" x1="${lineX}" y1="${rowStartY}" x2="${lineX}" y2="${rowStartY + totalLineLen}"
      stroke="${theme.border}" stroke-width="3" stroke-dasharray="${totalLineLen}" stroke-dashoffset="${totalLineLen}"
      style="animation:drawLine ${CYCLE_SEC}s 0.2s infinite ease-out both"/>
  `;

  rows.forEach((row, i) => {
    const y = rowStartY + i * rowStep;
    const delay = (0.25 + i * 0.35).toFixed(2);
    const nodeColor = i === 0 ? theme.accent : theme.squares[2];
    const headSvg = row.headTag
      ? `<tspan fill="${theme.accent}" font-weight="700">${escapeXml(row.headTag)}</tspan>`
      : '';

    commitsSvg += `
      <g class="anim-fade" style="animation:commitRow ${CYCLE_SEC}s ${delay}s infinite ease-out both">
        <rect x="${lineX - 7}" y="${y - 7}" width="14" height="14" rx="3" fill="${nodeColor}" stroke="${theme.card}" stroke-width="2"/>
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
  const textPool = `Tech Stack${stack.join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const extraCss = `
    @keyframes tileFlip {
      0%, 2% { opacity: 0; transform: scaleX(0.1); }
      14%, 86% { opacity: 1; transform: scaleX(1); }
      95%, 100% { opacity: 0; transform: scaleX(0.1); }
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
    const delay = (idx * 0.1).toFixed(2);
    const iconSize = 34;
    const iconX = x + (tileW - iconSize) / 2;
    const iconY = y + 20;

    tilesSvg += `
      <g class="anim-flip" style="transform-box:fill-box;transform-origin:center;animation:tileFlip ${CYCLE_SEC}s ${delay}s infinite ease-out both">
        <rect x="${x}" y="${y}" width="${tileW}" height="${tileH}" rx="8" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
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

  const textPool = `GitHub Stats${githubData.isSample ? 'Sample data' : ''}${metrics.map((m) => `${m.label}${m.value}`).join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const extraCss = `
    @keyframes blockDrop {
      0%, 2% { opacity: 0; transform: translateY(-28px); }
      14%, 86% { opacity: 1; transform: translateY(0); }
      95%, 100% { opacity: 0; transform: translateY(-28px); }
    }
    @keyframes numFade {
      0%, 8% { opacity: 0; }
      20%, 86% { opacity: 1; }
      95%, 100% { opacity: 0; }
    }
  `;

  const maxBlocks = 10;
  const logValues = metrics.map((m) => Math.log10(Math.max(0, m.value) + 1));
  const maxLog = Math.max(1, ...logValues);

  const padX = 48;
  const baseY = 316;
  const blockW = 64;
  const blockH = 18;
  const blockGap = 4;
  const colStep = (width - padX * 2 - blockW) / (metrics.length - 1);

  let towersSvg = '';
  metrics.forEach((m, colIdx) => {
    const x = Math.round(padX + colIdx * colStep);
    const blocks = m.value === 0 ? 1 : Math.max(1, Math.min(maxBlocks, Math.round((Math.log10(m.value + 1) / maxLog) * maxBlocks)));

    for (let b = 0; b < blocks; b++) {
      const y = baseY - (b + 1) * (blockH + blockGap);
      const shadeIdx = Math.min(4, 1 + Math.floor((b / maxBlocks) * 4));
      const delay = (colIdx * 0.14 + b * 0.08).toFixed(2);
      towersSvg += `<rect class="anim-drop" x="${x}" y="${y}" width="${blockW}" height="${blockH}" rx="3" fill="${theme.squares[shadeIdx]}" style="animation:blockDrop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
    }

    const topY = baseY - blocks * (blockH + blockGap) - 10;
    const numDelay = (colIdx * 0.14 + blocks * 0.08).toFixed(2);
    towersSvg += `
      <text class="anim-fade" x="${x + blockW / 2}" y="${topY}" text-anchor="middle" font-size="16" font-weight="700" class="text-main" style="animation:numFade ${CYCLE_SEC}s ${numDelay}s infinite ease-out both">${m.value}</text>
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

  // Allocate 100 squares proportionally using largest-remainder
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
    ? [theme.squares[3], theme.squares[4], theme.squares[2], theme.squares[1], theme.secondary]
    : [theme.squares[4], theme.squares[3], theme.squares[2], '#F7C6BF', theme.secondary];

  const squares100 = [];
  allocations.forEach((a, idx) => {
    const color = palette[idx % palette.length];
    for (let k = 0; k < a.count; k++) {
      squares100.push(color);
    }
  });

  const textPool = `Languages${githubData.isSample ? 'Sample data' : ''}${allocations.map((a) => `${a.name}${a.count}%`).join('')}`;
  const fontCss = await buildSubsetFontCss(textPool);
  const extraCss = popKeyframes('langPop');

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
    const delay = (i * 0.018).toFixed(2);
    gridSvg += `<rect class="anim-pop" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="3.5" fill="${squares100[i] || theme.squares[0]}" style="transform-box:fill-box;transform-origin:center;animation:langPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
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

  // Current streak from the end (allow today to be 0 if yesterday had contributions)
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

  const longestDatesText = longest.count ? `${longest.start} -> ${longest.end}` : 'No streak yet';
  const currentDatesText = current.count ? `${current.start} -> ${current.end}` : 'No active streak';
  const textPool = `Contribution StreakTotal ContributionsCurrent StreakLongest Streak${total}${current.count} days${longest.count} days${longestDatesText}${currentDatesText}${githubData.isSample ? 'Sample data' : ''}`;
  const fontCss = await buildSubsetFontCss(textPool);

  const extraCss = `
    ${popKeyframes('calPop')}
    @keyframes streakGlow {
      0%, 16% { fill: var(--base-fill); transform: scale(1); }
      24%, 84% { fill: ${theme.accentBright}; transform: scale(1.12); }
      94%, 100% { fill: var(--base-fill); transform: scale(1); }
    }
  `;

  // Left: 52-week contribution graph
  const graphX = 44;
  const graphY = 82;
  const cell = 15;
  const sq = 12;

  const maxCount = Math.max(
    1,
    ...weeks.flatMap((w) => (w.contributionDays || []).map((d) => d.contributionCount || 0))
  );

  // Map longest streak dates to sequential order for one-day-at-a-time highlight
  const longestOrder = new Map();
  let orderIdx = 0;
  for (const d of Array.from(longest.dates).sort()) {
    longestOrder.set(d, orderIdx++);
  }

  let calSvg = '';
  weeks.forEach((week, wIdx) => {
    (week.contributionDays || []).forEach((day, dIdx) => {
      const x = graphX + wIdx * cell;
      const y = graphY + dIdx * cell;
      const count = day.contributionCount || 0;
      const level = count === 0 ? 0 : Math.min(4, Math.ceil((count / maxCount) * 4));
      const fill = theme.squares[level];
      const delay = ((wIdx / 52) * 1.1 + dIdx * 0.03).toFixed(2);

      if (longest.dates.has(day.date)) {
        const sOrder = longestOrder.get(day.date) || 0;
        const glowDelay = (1.3 + sOrder * 0.06).toFixed(2);
        calSvg += `<rect x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}" style="--base-fill:${fill};transform-box:fill-box;transform-origin:center;animation:streakGlow ${CYCLE_SEC}s ${glowDelay}s infinite ease-out both"/>`;
      } else {
        calSvg += `<rect class="anim-pop" x="${x}" y="${y}" width="${sq}" height="${sq}" rx="2.5" fill="${fill}" style="transform-box:fill-box;transform-origin:center;animation:calPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
      }
    });
  });

  // Right: Streak summary
  const statX = 856;
  const statsSvg = `
    <g transform="translate(${statX}, 84)">
      <text x="0" y="0" font-size="13" font-weight="700" class="text-sec">TOTAL CONTRIBUTIONS</text>
      <text x="0" y="34" font-size="30" font-weight="700" class="text-main">${total}</text>

      <text x="0" y="84" font-size="13" font-weight="700" class="text-sec">CURRENT STREAK</text>
      <text x="0" y="114" font-size="24" font-weight="700" fill="${theme.accent}">${current.count} days</text>
      <text x="0" y="136" font-size="12" class="text-sec">${escapeXml(currentDatesText)}</text>

      <text x="0" y="182" font-size="13" font-weight="700" class="text-sec">LONGEST STREAK</text>
      <text x="0" y="212" font-size="24" font-weight="700" fill="${theme.accentBright}">${longest.count} days</text>
      <text x="0" y="234" font-size="12" class="text-sec">${escapeXml(longestDatesText)}</text>
    </g>
  `;

  const body = `
    <text x="44" y="46" font-size="16" font-weight="700" class="text-sec">CONTRIBUTION STREAK</text>
    ${githubData.isSample ? sampleBadge(theme, width - 136, 26) : ''}
    ${calSvg}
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
  const extraCss = popKeyframes('headPop');

  let squaresSvg = '';
  for (let i = 0; i < 6; i++) {
    const x = 44 + i * 18;
    const delay = (i * 0.08).toFixed(2);
    squaresSvg += `<rect class="anim-pop" x="${x}" y="35" width="13" height="13" rx="2.5" fill="${theme.squares[Math.min(4, i % 5)]}" style="transform-box:fill-box;transform-origin:center;animation:headPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
  }

  const body = `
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
  const extraCss = popKeyframes('projPop');

  // Wrap description cleanly into max 2 lines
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

  // Decorative 4x2 mini-squares in top-right
  let decoSvg = '';
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 4; c++) {
      const x = width - 104 + c * 16;
      const y = 28 + r * 16;
      const lvl = seededLevel(r + index, c, 4);
      const delay = ((c + r) * 0.12).toFixed(2);
      decoSvg += `<rect class="anim-pop" x="${x}" y="${y}" width="12" height="12" rx="2.5" fill="${theme.squares[lvl]}" style="transform-box:fill-box;transform-origin:center;animation:projPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
    }
  }

  let tagsSvg = '';
  let tagX = 36;
  tags.forEach((tag, i) => {
    const pillW = tag.length * 8 + 20;
    const delay = (0.3 + i * 0.12).toFixed(2);
    tagsSvg += `
      <g class="anim-pop" style="transform-box:fill-box;transform-origin:center;animation:projPop ${CYCLE_SEC}s ${delay}s infinite ease-out both">
        <rect x="${tagX}" y="162" width="${pillW}" height="26" rx="5" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1"/>
        <text x="${tagX + pillW / 2}" y="179" text-anchor="middle" font-size="12" class="text-sec">${escapeXml(tag)}</text>
      </g>
    `;
    tagX += pillW + 10;
  });

  const body = `
    ${decoSvg}
    <text x="36" y="50" font-size="22" font-weight="700" class="text-main">${escapeXml(project.name)}</text>
    <text x="36" y="88" font-size="14" class="text-sec">${escapeXml(line1)}</text>
    ${line2 ? `<text x="36" y="110" font-size="14" class="text-sec">${escapeXml(line2)}</text>` : ''}
    <rect x="36" y="134" width="10" height="10" rx="2.5" fill="${theme.accent}"/>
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

async function renderLinkCard(link, index, theme) {
  const width = 296;
  const height = 108;
  const textPool = `${link.label}${link.handle}`;
  const fontCss = await buildSubsetFontCss(textPool);
  const extraCss = popKeyframes('linkPop');

  const delay = (index * 0.15).toFixed(2);
  const body = `
    <g class="anim-pop" style="transform-box:fill-box;transform-origin:center;animation:linkPop ${CYCLE_SEC}s ${delay}s infinite ease-out both">
      <rect x="20" y="26" width="56" height="56" rx="10" fill="${theme.squares[0]}" stroke="${theme.border}" stroke-width="1.2"/>
      ${renderIconSvg(link.icon || link.label, { x: 34, y: 40, size: 28, color: theme.accent })}
      <text x="92" y="48" font-size="17" font-weight="700" class="text-main">${escapeXml(link.label)}</text>
      <text x="92" y="72" font-size="13" class="text-sec">${escapeXml(link.handle)}</text>
    </g>
  `;

  return wrapSvg({
    width,
    height,
    theme,
    fontCss,
    extraCss,
    body,
    title: `${link.label} (${link.handle})`,
  });
}

async function renderFooterCard(theme) {
  const width = 1280;
  const height = 104;
  const cmd = '$ git push origin main';
  const status = 'Everything up-to-date';
  const fontCss = await buildSubsetFontCss(`${cmd}${status}`);

  const extraCss = `
    ${popKeyframes('barPop')}
    @keyframes statusShow {
      0%, 16% { opacity: 0; }
      24%, 86% { opacity: 1; }
      95%, 100% { opacity: 0; }
    }
  `;

  const barCount = 28;
  const barX = 360;
  const barY = 44;
  let barSvg = '';
  for (let i = 0; i < barCount; i++) {
    const x = barX + i * 20;
    const delay = (i * 0.06).toFixed(2);
    const shade = theme.squares[Math.min(4, 1 + Math.floor((i / barCount) * 4))];
    barSvg += `<rect class="anim-pop" x="${x}" y="${barY}" width="14" height="14" rx="3" fill="${shade}" style="transform-box:fill-box;transform-origin:center;animation:barPop ${CYCLE_SEC}s ${delay}s infinite ease-out both"/>`;
  }

  const body = `
    <text x="44" y="57" font-size="16" font-weight="700" class="text-main">${cmd}</text>
    ${barSvg}
    <text class="anim-fade" x="${width - 44}" y="57" text-anchor="end" font-size="16" font-weight="700" fill="${theme.accent}" style="animation:statusShow ${CYCLE_SEC}s 0.2s infinite ease-out both">${status}</text>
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

function pictureTag(name, alt, widthAttr) {
  return `<picture>
  <source media="(prefers-color-scheme: dark)" srcset="profile/cards/${name}-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="profile/cards/${name}-light.svg" />
  <img alt="${escapeXml(alt)}" src="profile/cards/${name}-light.svg" width="${widthAttr}" />
</picture>`;
}

function buildReadme(config) {
  const projects = (config.projects || []).slice(0, 4);
  const links = (config.links || []).slice(0, 4);

  const projectLinks = projects.map(
    (p, i) => `<a href="${escapeXml(p.url)}">${pictureTag(`project-${i}`, `${p.name} — ${p.description}`, '49%')}</a>`
  );

  const linkButtons = links.map(
    (l, i) => `<a href="${escapeXml(l.url)}">${pictureTag(`link-${i}`, `${l.label}: ${l.handle}`, '23%')}</a>`
  );

  return `<div align="center">

${pictureTag('header', `${config.shortName} — ${config.role}`, '100%')}

${pictureTag('about', 'About — git log', '100%')}

${pictureTag('stack', 'Tech Stack', '100%')}

${pictureTag('stats', 'GitHub Stats', '49%')}
${pictureTag('languages', 'Languages', '49%')}

${pictureTag('streak', 'Contribution Streak', '100%')}

${pictureTag('projects-heading', 'Featured Projects', '100%')}

${projectLinks[0] || ''}
${projectLinks[1] || ''}

${projectLinks[2] || ''}
${projectLinks[3] || ''}

${linkButtons.join('\n')}

${pictureTag('footer', 'git push origin main — Everything up-to-date', '100%')}

</div>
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

  const writePair = async (baseName, renderFn) => {
    for (const mode of ['light', 'dark']) {
      const svg = await renderFn(THEMES[mode]);
      await fs.writeFile(path.join(cardsDir, `${baseName}-${mode}.svg`), svg, 'utf8');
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

  const links = (config.links || []).slice(0, 4);
  for (let i = 0; i < links.length; i++) {
    await writePair(`link-${i}`, (t) => renderLinkCard(links[i], i, t));
  }

  await writePair('footer', (t) => renderFooterCard(t));

  const readme = buildReadme(config);
  await fs.writeFile(path.join(rootDir, 'README.md'), readme, 'utf8');
  console.log('Rendered all SVG cards into profile/cards/ and updated README.md.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
