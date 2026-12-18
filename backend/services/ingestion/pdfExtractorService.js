const fs = require('fs/promises');
const path = require('path');
const crypto = require('crypto');
const config = require('../../config/env');
const { AppError } = require('../../utils/errors');
const { detectLanguageAndScript } = require('./languageService');

const DIAGRAM_DIR = path.resolve(config.pdf.storageDir, '../diagrams');

let pdfjsLibPromise = null;
function getPdfJs() {
  if (!pdfjsLibPromise) {
    pdfjsLibPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  }
  return pdfjsLibPromise;
}

class NodeCanvasFactory {
  constructor(createCanvas) {
    this.createCanvas = createCanvas;
  }
  create(width, height) {
    const canvas = this.createCanvas(Math.ceil(width), Math.ceil(height));
    const context = canvas.getContext('2d');
    return { canvas, context };
  }
  reset(canvasAndContext, width, height) {
    canvasAndContext.canvas.width = Math.ceil(width);
    canvasAndContext.canvas.height = Math.ceil(height);
  }
  destroy(canvasAndContext) {
    canvasAndContext.canvas.width = 0;
    canvasAndContext.canvas.height = 0;
    canvasAndContext.canvas = null;
    canvasAndContext.context = null;
  }
}

function joinLineItems(items) {
  const sorted = [...items].sort((a, b) => a.x - b.x);
  let out = '';
  let prev = null;

  for (const it of sorted) {
    const s = it.str;
    // Skip stray Wingdings/Symbol bullet glyphs mapped as isolated 'y' or 'l' at left margin
    if (!prev && (s === 'y' || s === 'l' || s === 'n') && it.fontSize >= 12 && sorted.length > 1) {
      continue;
    }
    if (!prev) {
      out = s;
      prev = it;
      continue;
    }

    const prevEnd = prev.x + (prev.width || prev.str.length * prev.fontSize * 0.45);
    const gap = it.x - prevEnd;
    const isSubOrSuper = it.fontSize <= prev.fontSize * 0.72 && Math.abs(it.y - prev.y) >= 1.5;

    if (isSubOrSuper || gap <= 1.5) {
      out += s;
    } else if (/^[,.;:!?)\]]/.test(s) || /[(\[]$/.test(out)) {
      out += s;
    } else {
      out += ' ' + s;
    }
    prev = it;
  }
  return out.replace(/\s+/g, ' ').trim();
}

function groupItemsIntoRawLines(items) {
  const positioned = items
    .filter((it) => typeof it.str === 'string' && it.str.trim().length > 0)
    .map((it) => ({
      str: it.str.trim(),
      x: it.transform ? it.transform[4] : 0,
      y: it.transform ? it.transform[5] : 0,
      width: it.width || 0,
      fontSize: it.height || (it.transform ? Math.abs(it.transform[3]) : 11)
    }));

  if (positioned.length === 0) return { lines: [], medianFont: 11 };

  const fontSizes = positioned.map((p) => p.fontSize).sort((a, b) => a - b);
  const medianFont = fontSizes[Math.floor(fontSizes.length / 2)] || 11;

  // Sort top-to-bottom (higher y first), then left-to-right
  positioned.sort((a, b) => {
    if (Math.abs(b.y - a.y) > 4.2) return b.y - a.y;
    return a.x - b.x;
  });

  const lines = [];
  for (const item of positioned) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(last.y - item.y) <= 4.2) {
      last.items.push(item);
    } else {
      lines.push({ y: item.y, items: [item] });
    }
  }

  const structuredLines = lines.map((line) => {
    const sorted = [...line.items].sort((a, b) => a.x - b.x);
    const text = joinLineItems(sorted);
    const avgFont = sorted.reduce((s, i) => s + i.fontSize, 0) / sorted.length;
    const minX = sorted[0].x;
    const maxX = Math.max(...sorted.map((i) => i.x + (i.width || i.str.length * i.fontSize * 0.45)));

    // Split multi-column cells if large horizontal gaps exist inside the line
    const segments = [];
    let currentSeg = [sorted[0]];
    for (let i = 1; i < sorted.length; i++) {
      const prev = sorted[i - 1];
      const prevEnd = prev.x + (prev.width || prev.str.length * prev.fontSize * 0.45);
      if (sorted[i].x - prevEnd > 24) {
        segments.push({
          x: currentSeg[0].x,
          text: joinLineItems(currentSeg),
          fontSize: currentSeg.reduce((s, c) => s + c.fontSize, 0) / currentSeg.length
        });
        currentSeg = [sorted[i]];
      } else {
        currentSeg.push(sorted[i]);
      }
    }
    segments.push({
      x: currentSeg[0].x,
      text: joinLineItems(currentSeg),
      fontSize: currentSeg.reduce((s, c) => s + c.fontSize, 0) / currentSeg.length
    });

    return {
      y: line.y,
      minX,
      maxX,
      fontSize: Number(avgFont.toFixed(1)),
      text,
      segments: segments.filter((s) => s.text.length > 0)
    };
  }).filter((l) => l.text.length > 0);

  return { lines: structuredLines, medianFont };
}

function detectRepeatedMarginNoise(rawPagesData) {
  const topBottomCounts = new Map();
  for (const p of rawPagesData) {
    const h = p.height || 792;
    for (const l of p.lines) {
      const isMargin = l.y >= h * 0.92 || l.y <= h * 0.085;
      if (!isMargin) continue;
      const norm = l.text.replace(/\b\d{1,4}\b/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
      if (norm.length <= 80) {
        topBottomCounts.set(norm, (topBottomCounts.get(norm) || 0) + 1);
      }
    }
  }
  const repeated = new Set();
  for (const [norm, count] of topBottomCounts.entries()) {
    if (count >= 2) repeated.add(norm);
  }
  return repeated;
}

function extractDiagramsAndTables(lines, pageWidth, pageHeight, medianFont) {
  const diagrams = [];
  const tables = [];
  const consumedLineIndices = new Set();

  // 1. Detect Fig. / Figure captions and capture nearby diagram labels
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const figMatch = line.text.match(/^(Fig\.?|Figure)\s*([\d.]+)\s*[:\-]?\s*(.*)$/i);
    if (!figMatch) continue;

    consumedLineIndices.add(i);
    const captionY = line.y;
    const labelCode = `${figMatch[1]} ${figMatch[2]}`.trim();
    const caption = line.text;

    // Collect short small-font label lines in the region above caption (within 240pt above)
    const labels = [];
    let topY = Math.min(pageHeight - 40, captionY + 220);
    for (let j = i - 1; j >= 0; j--) {
      const cand = lines[j];
      if (cand.y - captionY > 240) break;
      const isSmallLabel = cand.fontSize <= medianFont * 0.92 && cand.text.length <= 55;
      const isSymbolOrNumber = /^[+\-–\d\s.()]+$/.test(cand.text);
      if (isSmallLabel || isSymbolOrNumber) {
        if (!isSymbolOrNumber) labels.push(cand.text);
        consumedLineIndices.add(j);
        topY = Math.max(topY, cand.y + 20);
      } else if (cand.text.length > 70 && cand.fontSize >= medianFont * 0.95) {
        topY = cand.y - 12;
        break;
      }
    }

    diagrams.push({
      labelCode,
      caption,
      labels: [...new Set(labels)].slice(0, 20),
      boundingBox: {
        x: 36,
        y: Math.max(20, pageHeight - topY),
        width: Math.max(200, pageWidth - 72),
        height: Math.min(340, Math.max(140, topY - captionY + 36))
      }
    });
  }

  // 2. Detect Table captions & multi-column rows
  for (let i = 0; i < lines.length; i++) {
    if (consumedLineIndices.has(i)) continue;
    const line = lines[i];
    const tblMatch = line.text.match(/^Table\s*([\d.]+)\s*[:\-]?\s*(.*)$/i);
    const isTableCaption = Boolean(tblMatch);
    const looksLikeTableStart = !isTableCaption && line.segments.length >= 3 &&
      i + 2 < lines.length && lines[i + 1].segments.length >= 3 && lines[i + 2].segments.length >= 3;

    if (!isTableCaption && !looksLikeTableStart) continue;

    const caption = isTableCaption ? line.text : 'Extracted Table';
    const startIdx = isTableCaption ? i + 1 : i;
    const pendingIndices = isTableCaption ? [i] : [];

    const rowCandidates = [];
    for (let j = startIdx; j < lines.length && j < startIdx + 28; j++) {
      if (consumedLineIndices.has(j)) break;
      const rLine = lines[j];
      // Stop if we hit a clear heading, question, structured prefix, or long single-column prose
      if (/^(\d+\.\d+|Chapter|Unit|Section|Fig\.?|Figure|Definition|Formula|Example|Activity|Experiment|Learning Objective)\b/i.test(rLine.text)) break;
      if (/^\d+[.)]\s+[A-Z]/.test(rLine.text) || /\?$/.test(rLine.text.trim())) break;
      if (rowCandidates.length >= 2 && rLine.segments.length === 1 && rLine.text.length > 75) break;

      const splitCols = rLine.segments.length >= 2
        ? rLine.segments.map((s) => s.text)
        : rLine.text.split(/\s{2,}|\t|\s\|\s/).map((s) => s.trim()).filter(Boolean);

      if (splitCols.length >= 2) {
        rowCandidates.push(splitCols);
        pendingIndices.push(j);
      } else {
        break;
      }
    }

    if (rowCandidates.length >= 2) {
      pendingIndices.forEach((idxToMark) => consumedLineIndices.add(idxToMark));
      const headers = rowCandidates[0];
      const rows = rowCandidates.slice(1);
      tables.push({
        caption,
        headers,
        rows,
        yStart: line.y,
        yEnd: lines[Math.min(lines.length - 1, startIdx + rowCandidates.length - 1)].y
      });
    }
  }

  return { diagrams, tables, consumedLineIndices };
}

function buildCoherentPageBlocks(lines, pageWidth, pageHeight, medianFont, repeatedMarginNoise, pageNumber) {
  const runningHeadersFooters = [];
  const contentLines = [];

  for (const line of lines) {
    const isMarginY = line.y >= pageHeight * 0.92 || line.y <= pageHeight * 0.085;
    const norm = line.text.replace(/\b\d{1,4}\b/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
    const isPageNum = /^\d{1,4}$/.test(line.text.trim());
    if (isMarginY && (isPageNum || repeatedMarginNoise.has(norm) || line.text.includes('|Grade'))) {
      runningHeadersFooters.push(line.text);
      continue;
    }
    contentLines.push(line);
  }

  // Merge large-font chapter title fragments on chapter-opening pages (e.g. "Chapter" + "8" + "Journey Inside" + "the Atom")
  const mergedLines = [];
  let idx = 0;
  if (pageNumber <= 2) {
    const heroHeadingLines = [];
    const nonHeroLines = [];
    for (const l of contentLines) {
      if (l.y >= pageHeight * 0.65 && l.fontSize >= medianFont * 1.55 && l.text.length <= 45) {
        heroHeadingLines.push(l);
      } else {
        nonHeroLines.push(l);
      }
    }
    if (heroHeadingLines.length >= 2) {
      const chWord = heroHeadingLines.find((l) => /^chapter$/i.test(l.text));
      const chNum = heroHeadingLines.find((l) => /^\d{1,2}$/.test(l.text));
      const titleParts = heroHeadingLines
        .filter((l) => l !== chWord && l !== chNum)
        .sort((a, b) => b.y - a.y)
        .map((l) => l.text);
      const prefix = chWord && chNum ? `Chapter ${chNum.text}: ` : (chNum ? `Chapter ${chNum.text}: ` : '');
      const combinedTitle = `${prefix}${titleParts.join(' ')}`.replace(/\s+/g, ' ').trim();
      if (combinedTitle.length >= 4) {
        mergedLines.push({
          y: heroHeadingLines[0].y,
          minX: heroHeadingLines[0].minX,
          maxX: heroHeadingLines[0].maxX,
          fontSize: Math.max(...heroHeadingLines.map((l) => l.fontSize)),
          text: combinedTitle,
          segments: [{ x: heroHeadingLines[0].minX, text: combinedTitle, fontSize: heroHeadingLines[0].fontSize }],
          isMergedChapterHeader: true
        });
      }
      mergedLines.push(...nonHeroLines);
    } else {
      mergedLines.push(...contentLines);
    }
  } else {
    mergedLines.push(...contentLines);
  }

  // Extract diagrams & tables before paragraph grouping
  const { diagrams, tables, consumedLineIndices } = extractDiagramsAndTables(
    mergedLines,
    pageWidth,
    pageHeight,
    medianFont
  );

  // Separate narrow left/right margin callout lines from main column where possible
  const remainingLines = mergedLines.filter((_, i) => !consumedLineIndices.has(i));

  // Group consecutive lines into coherent blocks (headings, paragraphs, questions, equations)
  const blocks = [];
  let order = 0;
  let currentPara = null;

  const flushPara = () => {
    if (currentPara && currentPara.text.trim()) {
      blocks.push({
        blockType: currentPara.blockType,
        text: currentPara.text.replace(/\s+/g, ' ').trim(),
        order: order++,
        fontSize: currentPara.fontSize,
        xPos: Number(currentPara.xPos.toFixed(1)),
        yPos: Number(currentPara.yPos.toFixed(1)),
        region: currentPara.region
      });
    }
    currentPara = null;
  };

  for (const line of remainingLines) {
    const t = line.text.trim();
    if (!t) continue;

    // Detect isolated single-letter or pure punctuation noise
    if (/^[a-zA-Z]$/.test(t) || t.length < 2) continue;

    const isHeading = line.isMergedChapterHeader ||
      /^\d+\.\d+(?:\.\d+)?\s+[A-Z]/.test(t) ||
      (line.fontSize >= medianFont * 1.24 && t.length <= 120 && !/[.?]$/.test(t));

    if (isHeading) {
      flushPara();
      blocks.push({
        blockType: 'heading',
        text: t,
        order: order++,
        fontSize: line.fontSize,
        xPos: Number(line.minX.toFixed(1)),
        yPos: Number(line.y.toFixed(1)),
        region: 'main'
      });
      continue;
    }

    const isNewQuestionOrItem = /^(?:\d+[.)]|[ivx]+\)|[a-z]\)|Q\.?\s*\d+|Activity\s+\d+|Example\s+\d+|Learning Objective\s*:|Definition\s*:|Formula\s*:|Application\s*:|Let us|In-text Questions)/i.test(t);
    const isEquation = /[=∑∫√±×÷≈≠≤≥]/.test(t) && t.length < 110 && !/[a-z]{5,}\s+[a-z]{5,}\s+[a-z]{5,}\s+[a-z]{5,}/i.test(t);

    if (isEquation) {
      flushPara();
      blocks.push({
        blockType: 'equation',
        text: t,
        order: order++,
        fontSize: line.fontSize,
        xPos: Number(line.minX.toFixed(1)),
        yPos: Number(line.y.toFixed(1)),
        region: 'main'
      });
      continue;
    }

    const sameRegion = currentPara &&
      Math.abs(currentPara.lastY - line.y) <= line.fontSize * 1.9 &&
      Math.abs(currentPara.xPos - line.minX) <= 65 &&
      !isNewQuestionOrItem;

    if (sameRegion) {
      currentPara.text += (currentPara.text.endsWith('-') ? '' : ' ') + t;
      currentPara.lastY = line.y;
    } else {
      flushPara();
      currentPara = {
        blockType: 'paragraph',
        text: t,
        fontSize: line.fontSize,
        xPos: line.minX,
        yPos: line.y,
        lastY: line.y,
        region: 'main'
      };
    }
  }
  flushPara();

  // Detect multi-column layout if many lines start in distinct right-half x cluster
  const rightStarts = remainingLines.filter((l) => l.minX > pageWidth * 0.52 && l.text.length > 15).length;
  const layoutType = rightStarts > 8 ? 'multi_column' : (diagrams.length > 0 || tables.length > 0 ? 'mixed_regions' : 'single_column');

  return {
    blocks,
    diagrams,
    tables,
    runningHeadersFooters,
    layoutType,
    rawText: blocks.map((b) => b.text).join('\n')
  };
}

async function renderDiagramCrop(page, boundingBox) {
  const { createCanvas } = require('@napi-rs/canvas');
  const scale = 1.6;
  const viewport = page.getViewport({ scale });
  const factory = new NodeCanvasFactory(createCanvas);
  const { canvas, context } = factory.create(viewport.width, viewport.height);

  await page.render({ canvasContext: context, viewport, canvasFactory: factory }).promise;

  const sx = Math.max(0, Math.floor((boundingBox.x || 0) * scale));
  const sy = Math.max(0, Math.floor((boundingBox.y || 0) * scale));
  const sw = Math.min(canvas.width - sx, Math.floor((boundingBox.width || 400) * scale));
  const sh = Math.min(canvas.height - sy, Math.floor((boundingBox.height || 240) * scale));

  let pngBuffer;
  if (sw > 40 && sh > 40) {
    const cropCanvas = createCanvas(sw, sh);
    const cropCtx = cropCanvas.getContext('2d');
    cropCtx.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);
    pngBuffer = cropCanvas.toBuffer('image/png');
  } else {
    pngBuffer = canvas.toBuffer('image/png');
  }

  factory.destroy({ canvas, context });
  await fs.mkdir(DIAGRAM_DIR, { recursive: true });
  const filename = `diag-${crypto.randomUUID()}.png`;
  await fs.writeFile(path.join(DIAGRAM_DIR, filename), pngBuffer);
  return filename;
}

async function runOcrOnPdfPage(page) {
  const { createCanvas } = require('@napi-rs/canvas');
  const Tesseract = require('tesseract.js');

  const viewport = page.getViewport({ scale: 2.0 });
  const factory = new NodeCanvasFactory(createCanvas);
  const { canvas, context } = factory.create(viewport.width, viewport.height);

  await page.render({ canvasContext: context, viewport, canvasFactory: factory }).promise;

  const pngBuffer = canvas.toBuffer('image/png');
  factory.destroy({ canvas, context });

  const result = await Tesseract.recognize(pngBuffer, config.ocr.languages);
  const text = (result?.data?.text || '').trim();
  const confidence = typeof result?.data?.confidence === 'number' ? result.data.confidence : null;

  return { text, confidence };
}

async function inspectAndExtractPdf(filePath, { onProgress } = {}) {
  const pdfjsLib = await getPdfJs();
  const data = new Uint8Array(await fs.readFile(filePath));
  const pdfDoc = await pdfjsLib.getDocument({ data, verbosity: 0 }).promise;

  const pageCount = pdfDoc.numPages;
  if (pageCount > config.pdf.maxPages) {
    throw new AppError(
      `PDF exceeds maximum allowed page limit (${config.pdf.maxPages} pages).`,
      400,
      'PDF_PAGE_LIMIT_EXCEEDED'
    );
  }

  let pdfMeta = {};
  try {
    const meta = await pdfDoc.getMetadata();
    pdfMeta = meta?.info || {};
  } catch {
    pdfMeta = {};
  }

  const OPS = pdfjsLib.OPS || {};
  const imageOps = new Set([
    OPS.paintImageXObject,
    OPS.paintInlineImageXObject,
    OPS.paintImageMaskXObject
  ].filter(Boolean));

  if (onProgress) await onProgress('extracting');

  // Pass 1: Gather raw positioned lines & image counts across all pages for margin-noise detection
  const rawPagesData = [];
  for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
    const page = await pdfDoc.getPage(pageNum);
    const viewport = page.getViewport({ scale: 1.0 });
    const textContent = await page.getTextContent();
    const { lines, medianFont } = groupItemsIntoRawLines(textContent.items);

    let embeddedImageCount = 0;
    try {
      const opList = await page.getOperatorList();
      for (const fn of opList.fnArray || []) {
        if (imageOps.has(fn)) embeddedImageCount++;
      }
    } catch {
      embeddedImageCount = 0;
    }

    rawPagesData.push({
      pageNumber: pageNum,
      page,
      width: Math.round(viewport.width),
      height: Math.round(viewport.height),
      lines,
      medianFont,
      embeddedImageCount
    });
  }

  const repeatedMarginNoise = detectRepeatedMarginNoise(rawPagesData);

  const pageDimensions = [];
  const extractedPages = [];
  let hasTextLayer = false;
  let hasEmbeddedImages = false;
  let textPageCount = 0;
  let scannedPageCount = 0;
  let mixedPageCount = 0;

  // Pass 2: Build layout-aware coherent blocks, tables, diagram crops & selective OCR
  for (const p of rawPagesData) {
    pageDimensions.push({ pageNumber: p.pageNumber, width: p.width, height: p.height });
    if (p.embeddedImageCount > 0) hasEmbeddedImages = true;

    const layout = buildCoherentPageBlocks(
      p.lines,
      p.width,
      p.height,
      p.medianFont,
      repeatedMarginNoise,
      p.pageNumber
    );

    const nativeLen = layout.rawText.replace(/\s+/g, '').length;
    const minChars = config.ocr.minTextCharsPerPage;

    let pageType = 'empty';
    if (nativeLen >= minChars && p.embeddedImageCount > 0) {
      pageType = 'mixed';
      mixedPageCount++;
      hasTextLayer = true;
    } else if (nativeLen >= minChars) {
      pageType = 'text';
      textPageCount++;
      hasTextLayer = true;
    } else if (p.embeddedImageCount > 0) {
      pageType = 'scanned';
      scannedPageCount++;
    }

    // Render and store cropped PNG visual references for detected figure diagrams
    for (const diag of layout.diagrams) {
      try {
        diag.imageFilename = await renderDiagramCrop(p.page, diag.boundingBox);
      } catch {
        diag.imageFilename = null;
      }
    }

    let finalRawText = layout.rawText;
    let finalBlocks = layout.blocks;
    let extractionMethod = nativeLen > 0 ? 'native_pdf' : 'none';
    let extractionStatus = 'completed';
    let ocrConfidence = null;
    let errorMessage = null;

    // Selective OCR: only when native text is insufficient on a scanned/sparse page
    const needsOcr = config.ocr.enabled && (pageType === 'scanned' || (pageType === 'mixed' && nativeLen < minChars));
    if (needsOcr) {
      if (onProgress) await onProgress('ocr_processing');
      try {
        const ocr = await runOcrOnPdfPage(p.page);
        if (ocr.text) {
          ocrConfidence = ocr.confidence;
          if (nativeLen > 0) {
            finalRawText = `${layout.rawText}\n${ocr.text}`.trim();
            extractionMethod = 'hybrid';
          } else {
            finalRawText = ocr.text;
            extractionMethod = 'ocr';
          }
          const ocrParas = ocr.text.split(/\n{2,}/).map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
          ocrParas.forEach((para, idx) => {
            finalBlocks.push({
              blockType: 'paragraph',
              text: para,
              order: finalBlocks.length + idx,
              fontSize: null,
              xPos: null,
              yPos: null,
              region: 'ocr'
            });
          });
        } else if (nativeLen === 0) {
          extractionMethod = 'ocr';
        }
      } catch (ocrErr) {
        extractionMethod = nativeLen > 0 ? 'native_pdf' : 'failed';
        extractionStatus = nativeLen > 0 ? 'completed' : 'failed';
        errorMessage = `OCR failed on page ${p.pageNumber}: ${ocrErr.message}`;
      }
    }

    const normalizedText = finalRawText.replace(/\s+/g, ' ').trim();
    const { language, script } = detectLanguageAndScript(normalizedText);

    extractedPages.push({
      pageNumber: p.pageNumber,
      width: p.width,
      height: p.height,
      pageType,
      extractionMethod,
      extractionStatus,
      errorMessage,
      ocrConfidence,
      detectedLanguage: language,
      detectedScript: script,
      rawText: finalRawText,
      normalizedText,
      blocks: finalBlocks,
      tables: layout.tables,
      diagrams: layout.diagrams,
      runningHeadersFooters: layout.runningHeadersFooters,
      layoutType: layout.layoutType,
      embeddedImageCount: p.embeddedImageCount
    });
  }

  let pdfClassification = 'unknown';
  if (mixedPageCount > 0 || (textPageCount > 0 && scannedPageCount > 0)) {
    pdfClassification = 'mixed';
  } else if (scannedPageCount > 0) {
    pdfClassification = 'image_scanned';
  } else if (textPageCount > 0) {
    pdfClassification = 'text_based';
  }

  return {
    inspection: {
      pageCount,
      pdfClassification,
      hasTextLayer,
      hasEmbeddedImages,
      pageDimensions,
      pdfMetadata: {
        title: pdfMeta.Title || null,
        author: pdfMeta.Author || null,
        subject: pdfMeta.Subject || null,
        creator: pdfMeta.Creator || null
      }
    },
    pages: extractedPages
  };
}

function getSafeDiagramPath(filename) {
  if (!filename || !/^diag-[0-9a-f-]{36}\.png$/i.test(filename)) {
    return null;
  }
  return path.join(DIAGRAM_DIR, filename);
}

module.exports = {
  inspectAndExtractPdf,
  getSafeDiagramPath
};
