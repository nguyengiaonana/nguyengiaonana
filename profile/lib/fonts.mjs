import fs from 'node:fs/promises';
import path from 'node:path';
import subsetFont from 'subset-font';

let regularFontBuf = null;
let boldFontBuf = null;

export async function loadFonts(fontsDir) {
  if (!regularFontBuf) {
    regularFontBuf = await fs.readFile(path.join(fontsDir, 'JetBrainsMono-Regular.ttf'));
  }
  if (!boldFontBuf) {
    boldFontBuf = await fs.readFile(path.join(fontsDir, 'JetBrainsMono-Bold.ttf'));
  }
}

/**
 * Subsets JetBrains Mono Regular and Bold to only the characters used in the card
 * and returns @font-face CSS rules with base64-encoded woff2 data URIs.
 */
export async function buildSubsetFontCss(text, { includeBold = true } = {}) {
  const uniqueChars = Array.from(new Set(String(text) + ' ')).join('');
  const regSub = await subsetFont(regularFontBuf, uniqueChars, { targetFormat: 'woff2' });
  const regB64 = Buffer.from(regSub).toString('base64');

  let css = `
    @font-face {
      font-family: 'JetBrains Mono';
      font-style: normal;
      font-weight: 400;
      src: url("data:font/woff2;base64,${regB64}") format("woff2");
    }
  `;

  if (includeBold) {
    const boldSub = await subsetFont(boldFontBuf, uniqueChars, { targetFormat: 'woff2' });
    const boldB64 = Buffer.from(boldSub).toString('base64');
    css += `
    @font-face {
      font-family: 'JetBrains Mono';
      font-style: normal;
      font-weight: 700;
      src: url("data:font/woff2;base64,${boldB64}") format("woff2");
    }
    `;
  }

  return css;
}
