import {
	PDFArray,
	PDFDocument,
	PDFName,
	PDFString,
	StandardFonts,
	rgb,
	type PDFFont,
	type PDFPage,
	type RGB
} from 'pdf-lib';
import {
	findCustomSection,
	formatEntryLinkLabel,
	getEffectiveSectionOrder,
	getResolvedContactItems,
	getSectionTitle,
	parseFormattedRuns,
	resolveContactItemHref,
	resolveEntryHref,
	type TextRun
} from '#lib/resume/format';
import {
	FONT_META,
	type FontKey,
	type ResumeContent,
	type ResumeEntry,
	type ResumeSnapshot,
	type SectionKey,
	type TemplateKey
} from '#lib/resume/schema';
import { computeSnapshotHash } from '#lib/resume/hash';

const A4_WIDTH = 595.28;
const A4_HEIGHT = 841.89;

interface FontBundle {
	regular: PDFFont;
	bold: PDFFont;
	italic: PDFFont;
	boldItalic: PDFFont;
}

const WINANSI_MAP: Record<string, string> = {
	'→': '->',
	'←': '<-',
	'↔': '<->',
	'✓': '*',
	'✔': '*',
	'★': '*',
	'☆': '*',
	'•': '-',
	'·': '|',
	'–': '-',
	'—': '-',
	'“': '"',
	'”': '"',
	'‘': "'",
	'’': "'",
	'…': '...',
	'\u00A0': ' ',
	'\u200B': '',
	'\u20AC': 'EUR',
	'\u2212': '-',
	'\u2265': '>=',
	'\u2264': '<=',
	'\u2260': '!=',
	'\u00B1': '+/-',
	'\u00D7': 'x',
	'\u00F7': '/',
	'\u2248': '~',
	'\u221E': 'inf'
};

function toWinAnsiSafe(input: string): string {
	let out = '';
	for (const ch of input) {
		if (ch in WINANSI_MAP) {
			out += WINANSI_MAP[ch];
			continue;
		}
		const code = ch.charCodeAt(0);
		if ((code >= 32 && code <= 126) || (code >= 160 && code <= 255)) {
			out += ch;
		}
	}
	return out;
}

function hexToRgb(hex: string): RGB {
	const cleaned = hex.replace('#', '');
	const r = parseInt(cleaned.slice(0, 2), 16) / 255;
	const g = parseInt(cleaned.slice(2, 4), 16) / 255;
	const b = parseInt(cleaned.slice(4, 6), 16) / 255;
	return rgb(
		Number.isFinite(r) ? r : 0.08,
		Number.isFinite(g) ? g : 0.23,
		Number.isFinite(b) ? b : 0.19
	);
}

function addUriAnnotation(
	doc: PDFDocument,
	page: PDFPage,
	x: number,
	y: number,
	width: number,
	height: number,
	uri: string
) {
	const linkDict = doc.context.obj({
		Type: 'Annot',
		Subtype: 'Link',
		Rect: [x, y, x + width, y + height],
		Border: [0, 0, 0],
		A: {
			Type: 'Action',
			S: 'URI',
			URI: PDFString.of(uri)
		}
	});
	const linkRef = doc.context.register(linkDict);
	const annots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
	if (annots) {
		annots.push(linkRef);
	} else {
		page.node.set(PDFName.of('Annots'), doc.context.obj([linkRef]));
	}
}

function resolvePdfFamily(
	key: FontKey,
	tpl: TemplateKey,
	role: 'heading' | 'body'
): 'serif' | 'sans' | 'mono' {
	const meta = FONT_META.find((f) => f.id === key);
	if (meta && meta.pdfFamily !== 'template') return meta.pdfFamily;

	if (role === 'heading') {
		if (
			tpl === 'atelier' ||
			tpl === 'monograph' ||
			tpl === 'executive' ||
			tpl === 'harvard' ||
			tpl === 'gazette' ||
			tpl === 'ledger' ||
			tpl === 'folio' ||
			tpl === 'cambridge'
		) {
			return 'serif';
		}
		return 'sans';
	}
	if (tpl === 'monograph' || tpl === 'harvard' || tpl === 'cambridge') return 'serif';
	return 'sans';
}

interface StyledToken {
	text: string;
	bold: boolean;
	italic: boolean;
	spaceAfter: boolean;
}

/** Shrink a single-line heading until it fits maxWidth (never below 45%). */
function fitFontSize(text: string, font: PDFFont, desiredSize: number, maxWidth: number): number {
	if (!text || maxWidth <= 0) return desiredSize;
	let size = desiredSize;
	while (size > desiredSize * 0.45 && font.widthOfTextAtSize(text, size) > maxWidth) {
		size -= 0.5;
	}
	return size;
}

function pickFont(bundle: FontBundle, bold: boolean, italic: boolean): PDFFont {
	if (bold && italic) return bundle.boldItalic;
	if (bold) return bundle.bold;
	if (italic) return bundle.italic;
	return bundle.regular;
}

function wrapRunsToLines(
	runs: TextRun[],
	bundle: FontBundle,
	fontSize: number,
	maxWidth: number
): Array<StyledToken[]> {
	const tokens: StyledToken[] = [];
	for (const run of runs) {
		const safe = toWinAnsiSafe(run.text);
		const parts = safe.split(/(\s+)/);
		for (const p of parts) {
			if (!p) continue;
			if (/^\s+$/.test(p)) {
				if (tokens.length > 0) tokens[tokens.length - 1].spaceAfter = true;
			} else {
				tokens.push({ text: p, bold: run.bold, italic: run.italic, spaceAfter: false });
			}
		}
	}

	if (tokens.length === 0) return [];

	// Break overlong tokens (URLs, emails, hashes) by characters so nothing
	// is ever drawn past the page margin.
	const expanded: StyledToken[] = [];
	for (const tok of tokens) {
		const font = pickFont(bundle, tok.bold, tok.italic);
		if (font.widthOfTextAtSize(tok.text, fontSize) <= maxWidth || tok.text.length <= 1) {
			expanded.push(tok);
			continue;
		}
		let chunk = '';
		const chunks: string[] = [];
		for (const ch of tok.text) {
			const next = chunk + ch;
			if (chunk && font.widthOfTextAtSize(next, fontSize) > maxWidth) {
				chunks.push(chunk);
				chunk = ch;
			} else {
				chunk = next;
			}
		}
		if (chunk) chunks.push(chunk);
		chunks.forEach((c, i) => {
			expanded.push({
				text: c,
				bold: tok.bold,
				italic: tok.italic,
				spaceAfter: i === chunks.length - 1 ? tok.spaceAfter : false
			});
		});
	}
	tokens.length = 0;
	tokens.push(...expanded);

	const lines: Array<StyledToken[]> = [];
	let currentLine: StyledToken[] = [];
	let currentWidth = 0;

	for (const tok of tokens) {
		const font = pickFont(bundle, tok.bold, tok.italic);
		const wordW = font.widthOfTextAtSize(tok.text, fontSize);
		const spaceW = tok.spaceAfter ? font.widthOfTextAtSize(' ', fontSize) : 0;

		if (currentLine.length > 0 && currentWidth + wordW > maxWidth) {
			lines.push(currentLine);
			currentLine = [{ ...tok }];
			currentWidth = wordW + spaceW;
		} else {
			currentLine.push({ ...tok });
			currentWidth += wordW + spaceW;
		}
	}
	if (currentLine.length > 0) {
		lines.push(currentLine);
	}
	return lines;
}

function sectionHasContent(content: ResumeContent, sec: SectionKey): boolean {
	if (sec === 'summary') return content.summary.trim().length > 0;
	if (sec === 'skills') return content.skills.trim().length > 0;
	if (sec === 'experience' || sec === 'projects' || sec === 'education') {
		return content[sec].length > 0;
	}
	const custom = findCustomSection(content, sec);
	if (!custom) return false;
	return custom.layout === 'entries' ? custom.entries.length > 0 : custom.text.trim().length > 0;
}

/**
 * RFC 6266 Content-Disposition for resume downloads: ASCII fallback
 * `filename=` plus RFC 5987 `filename*=UTF-8''...` so unicode names
 * (CJK/Arabic/accented) survive intact on every browser/OS instead of
 * being mangled to underscores or rejected as invalid headers.
 */
export function pdfContentDisposition(filename: string): string {
	const ascii = filename
		.replace(/[^\x20-\x7e]/g, '_')
		.replace(/"/g, "'")
		.replace(/\s+/g, ' ')
		.trim()
		.replace(/^[.]+/, '');
	const encoded = encodeURIComponent(filename).replace(
		/['()]/g,
		(c) => '%' + c.charCodeAt(0).toString(16).toUpperCase()
	);
	return `attachment; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

/**
 * In-process PDF byte cache (bounded FIFO, 32 entries). Rendering repeats
 * identically for unchanged snapshots (re-downloads, share hits during a
 * warm serverless instance), and layout is the expensive part — keyed by
 * the canonical snapshot hash so any content/style change re-renders.
 */
const pdfByteCache = new Map<string, Uint8Array>();
const PDF_CACHE_MAX = 32;

export async function generateResumePdf(snapshot: ResumeSnapshot): Promise<Uint8Array> {
	const cacheKey = computeSnapshotHash(snapshot);
	const cached = pdfByteCache.get(cacheKey);
	if (cached) return cached;

	const { content, style } = snapshot;
	const doc = await PDFDocument.create();

	const sans: FontBundle = {
		regular: await doc.embedFont(StandardFonts.Helvetica),
		bold: await doc.embedFont(StandardFonts.HelveticaBold),
		italic: await doc.embedFont(StandardFonts.HelveticaOblique),
		boldItalic: await doc.embedFont(StandardFonts.HelveticaBoldOblique)
	};
	const serif: FontBundle = {
		regular: await doc.embedFont(StandardFonts.TimesRoman),
		bold: await doc.embedFont(StandardFonts.TimesRomanBold),
		italic: await doc.embedFont(StandardFonts.TimesRomanItalic),
		boldItalic: await doc.embedFont(StandardFonts.TimesRomanBoldItalic)
	};
	const monoFont = await doc.embedFont(StandardFonts.Courier);
	const monoBoldFont = await doc.embedFont(StandardFonts.CourierBold);
	const mono: FontBundle = {
		regular: monoFont,
		bold: monoBoldFont,
		italic: await doc.embedFont(StandardFonts.CourierOblique),
		boldItalic: monoBoldFont
	};

	const bundles = { sans, serif, mono };
	const hBundle = bundles[resolvePdfFamily(style.headingFont, style.tpl, 'heading')];
	const bBundle = bundles[resolvePdfFamily(style.bodyFont, style.tpl, 'body')];

	const accent = hexToRgb(style.color || '#143B30');
	const ink = rgb(0.09, 0.1, 0.11);
	const muted = rgb(0.36, 0.34, 0.31);
	const hairline = rgb(0.86, 0.84, 0.8);
	const softBand = rgb(0.96, 0.95, 0.93);

	const densityScale = style.density === 'compact' ? 0.8 : style.density === 'airy' ? 1.2 : 1.0;
	const marginX = style.density === 'compact' ? 34 : style.density === 'airy' ? 48 : 40;
	const marginY = style.density === 'compact' ? 32 : style.density === 'airy' ? 48 : 40;
	const basePt = Math.max(8.5, Math.min(13, (style.size || 14) * 0.72));
	const lineHeightMult = Math.max(1.15, Math.min(2.0, style.lineHeight || 1.5));
	const lineStep = basePt * lineHeightMult;
	const secGap = 14 * densityScale;
	const itemGap = 7.5 * densityScale;
	const useBullets = style.bullets !== false;
	const justifyBody = style.textAlign === 'justify';

	const usablePageHeight = A4_HEIGHT - marginY * 2;
	let page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
	let y = A4_HEIGHT - marginY;

	function ensureSpace(neededPt: number, customMarginTop = marginY) {
		const atFreshPageTop = y >= A4_HEIGHT - marginY - 0.5;
		if (!atFreshPageTop && y - neededPt < marginY) {
			page = doc.addPage([A4_WIDTH, A4_HEIGHT]);
			y = A4_HEIGHT - customMarginTop;
		}
	}

	function measureTokensNaturalWidth(tokens: StyledToken[], bundle: FontBundle, fontSize: number) {
		let total = 0;
		for (let i = 0; i < tokens.length; i++) {
			const f = pickFont(bundle, tokens[i].bold, tokens[i].italic);
			const str =
				tokens[i].spaceAfter && i < tokens.length - 1 ? `${tokens[i].text} ` : tokens[i].text;
			total += f.widthOfTextAtSize(str, fontSize);
		}
		return total;
	}

	/**
	 * Draws one line preserving explicit ASCII spaces between all words (even across bold/italic shifts
	 * or justified word stretching) so PDF text extractors and ATS parsers read clean separated words.
	 */
	function drawTokensLine(
		tokens: StyledToken[],
		bundle: FontBundle,
		startX: number,
		lineY: number,
		fontSize: number,
		color: RGB,
		options?: { centeredWidth?: number; justifyWidth?: number }
	) {
		if (tokens.length === 0) return;

		if (options?.justifyWidth && tokens.length >= 2) {
			const natW = measureTokensNaturalWidth(tokens, bundle, fontSize);
			const extraTotal = options.justifyWidth - natW;
			if (extraTotal > 0 && extraTotal <= options.justifyWidth * 0.35) {
				const extraGap = extraTotal / (tokens.length - 1);
				let dx = startX;
				for (let i = 0; i < tokens.length; i++) {
					const tok = tokens[i];
					const font = pickFont(bundle, tok.bold, tok.italic);
					const withSpace = tok.spaceAfter ? `${tok.text} ` : tok.text;
					page.drawText(withSpace, { x: dx, y: lineY, size: fontSize, font, color });
					dx +=
						font.widthOfTextAtSize(withSpace, fontSize) + (i < tokens.length - 1 ? extraGap : 0);
				}
				return;
			}
		}

		let drawX = startX;
		if (options?.centeredWidth !== undefined) {
			const totalW = measureTokensNaturalWidth(tokens, bundle, fontSize);
			drawX = startX + Math.max(0, (options.centeredWidth - totalW) / 2);
		}

		// Merge contiguous tokens sharing formatting so stream extraction keeps clean words & spaces
		const segments: Array<{ text: string; bold: boolean; italic: boolean }> = [];
		for (let i = 0; i < tokens.length; i++) {
			const tok = tokens[i];
			const includeTrailing =
				tok.spaceAfter && (i < tokens.length - 1 || options?.centeredWidth === undefined);
			const piece = includeTrailing ? `${tok.text} ` : tok.text;
			const prev = segments[segments.length - 1];
			if (prev && prev.bold === tok.bold && prev.italic === tok.italic) {
				prev.text += piece;
			} else {
				segments.push({ text: piece, bold: tok.bold, italic: tok.italic });
			}
		}

		for (const seg of segments) {
			const font = pickFont(bundle, seg.bold, seg.italic);
			page.drawText(seg.text, { x: drawX, y: lineY, size: fontSize, font, color });
			drawX += font.widthOfTextAtSize(seg.text, fontSize);
		}
	}

	function measureParagraph(
		rawText: string,
		bundle: FontBundle,
		fontSize: number,
		maxWidth: number,
		extraAfter = 0
	) {
		const runs = parseFormattedRuns(rawText);
		const lines = wrapRunsToLines(runs, bundle, fontSize, maxWidth);
		const height = lines.length * lineStep + (lines.length > 0 ? extraAfter : 0);
		return { lines, height };
	}

	function drawParagraph(
		rawText: string,
		bundle: FontBundle,
		x: number,
		maxWidth: number,
		fontSize: number,
		color: RGB,
		options?: { centered?: boolean; extraAfter?: number; justify?: boolean }
	) {
		const extraAfter = options?.extraAfter ?? 0;
		const { lines, height } = measureParagraph(rawText, bundle, fontSize, maxWidth, extraAfter);
		if (height > 0 && height <= usablePageHeight - 1) {
			ensureSpace(height);
		}
		for (let li = 0; li < lines.length; li++) {
			const isLast = li === lines.length - 1;
			ensureSpace(lineStep);
			y -= lineStep * 0.82;
			drawTokensLine(lines[li], bundle, x, y, fontSize, color, {
				centeredWidth: options?.centered ? maxWidth : undefined,
				justifyWidth: options?.justify && !options?.centered && !isLast ? maxWidth : undefined
			});
			y -= lineStep * 0.18;
		}
		if (extraAfter) y -= extraAfter;
	}

	const contactItems = getResolvedContactItems(content);

	function drawContactFlow(startX: number, maxWidth: number, centered = false) {
		if (contactItems.length === 0) return;
		const cSize = basePt * 0.88;
		const sep = ' | ';
		const sepW = bBundle.regular.widthOfTextAtSize(sep, cSize);

		const rows: Array<Array<{ label: string; href: string | null; width: number }>> = [];
		let row: Array<{ label: string; href: string | null; width: number }> = [];
		let rowW = 0;

		for (const item of contactItems) {
			const safeLabel = toWinAnsiSafe(item.label.trim());
			if (!safeLabel) continue;
			const href = resolveContactItemHref(item);
			const w = bBundle.regular.widthOfTextAtSize(safeLabel, cSize);

			if (w > maxWidth) {
				// Single oversize item (long URL/email): wrap it across rows.
				if (row.length > 0) {
					rows.push(row);
					row = [];
					rowW = 0;
				}
				const chunks = wrapRunsToLines(
					[{ text: safeLabel, bold: false, italic: false }],
					bBundle,
					cSize,
					maxWidth
				);
				for (const lineToks of chunks) {
					const text = lineToks
						.map((t) => t.text + (t.spaceAfter ? ' ' : ''))
						.join('')
						.trimEnd();
					rows.push([{ label: text, href, width: bBundle.regular.widthOfTextAtSize(text, cSize) }]);
				}
				continue;
			}

			const need = (row.length > 0 ? sepW : 0) + w;
			if (row.length > 0 && rowW + need > maxWidth) {
				rows.push(row);
				row = [{ label: safeLabel, href, width: w }];
				rowW = w;
			} else {
				row.push({ label: safeLabel, href, width: w });
				rowW += need;
			}
		}
		if (row.length > 0) rows.push(row);

		for (const r of rows) {
			ensureSpace(lineStep);
			y -= cSize * 1.15;
			const totalRowW = r.reduce((acc, it) => acc + it.width, 0) + Math.max(0, r.length - 1) * sepW;
			let cx = centered ? startX + Math.max(0, (maxWidth - totalRowW) / 2) : startX;

			for (let i = 0; i < r.length; i++) {
				const it = r[i];
				page.drawText(it.label, {
					x: cx,
					y,
					size: cSize,
					font: bBundle.regular,
					color: it.href ? accent : muted
				});
				if (it.href) {
					addUriAnnotation(doc, page, cx, y - 2, it.width, cSize + 3, it.href);
				}
				cx += it.width;
				if (i < r.length - 1) {
					page.drawText(sep, { x: cx, y, size: cSize, font: bBundle.regular, color: hairline });
					cx += sepW;
				}
			}
			y -= cSize * 0.28;
		}
	}

	function measureEntryLayout(entry: ResumeEntry, maxWidth: number, timelineSpine: boolean) {
		const contentOffset = timelineSpine ? 12 : 0;
		const effWidth = Math.max(120, maxWidth - contentOffset);
		const headingText = toWinAnsiSafe(
			[entry.title.trim(), entry.subtitle.trim()].filter(Boolean).join(', ') || 'Untitled entry'
		);
		const dateText = toWinAnsiSafe(entry.dates.trim());
		// Shrink an over-wide date so it can never overlap the title or
		// push past the left margin, then reserve its true width.
		let dateSize = basePt * 0.86;
		while (
			dateText &&
			dateSize > basePt * 0.5 &&
			bBundle.regular.widthOfTextAtSize(dateText, dateSize) > effWidth * 0.45
		) {
			dateSize -= 0.5;
		}
		const dateW = dateText ? bBundle.regular.widthOfTextAtSize(dateText, dateSize) + 12 : 0;
		const titleLines = wrapRunsToLines(
			[{ text: headingText, bold: true, italic: false }],
			hBundle,
			basePt * 1.02,
			Math.max(120, effWidth - dateW)
		);
		const entryHref = resolveEntryHref(entry.url);
		const entryLinkLabel = entryHref ? toWinAnsiSafe(formatEntryLinkLabel(entry.url)) : '';
		const linkSize = basePt * 0.84;
		const wrapLinkLines = (label: string, widthLimit: number): string[] => {
			if (!label) return [];
			if (bBundle.regular.widthOfTextAtSize(label, linkSize) <= widthLimit) return [label];
			const segments = label.match(/[^/?&=-]+[/?&=-]?/g) ?? [label];
			const wrapped: string[] = [];
			let current = '';
			for (const seg of segments) {
				const candidate = current + seg;
				if (bBundle.regular.widthOfTextAtSize(candidate, linkSize) <= widthLimit) {
					current = candidate;
					continue;
				}
				if (current) {
					wrapped.push(current);
					current = '';
				}
				if (bBundle.regular.widthOfTextAtSize(seg, linkSize) <= widthLimit) {
					current = seg;
				} else {
					for (const ch of seg) {
						if (current && bBundle.regular.widthOfTextAtSize(current + ch, linkSize) > widthLimit) {
							wrapped.push(current);
							current = ch;
						} else {
							current += ch;
						}
					}
				}
			}
			if (current) wrapped.push(current);
			return wrapped;
		};
		const linkLines = entryHref && entryLinkLabel ? wrapLinkLines(entryLinkLabel, effWidth) : [];
		const linkHref = linkLines.length > 0 ? entryHref : null;
		const linkLineStep = lineStep * 0.92;
		const linkHeight = linkLines.length * linkLineStep;

		const bulletIndent = useBullets ? 12 : 0;
		const bulletTextWidth = effWidth - bulletIndent;
		const bulletGroups: Array<Array<StyledToken[]>> = [];
		for (const b of entry.bullets) {
			if (!b.trim()) continue;
			const lines = wrapRunsToLines(parseFormattedRuns(b), bBundle, basePt, bulletTextWidth);
			if (lines.length > 0) bulletGroups.push(lines);
		}
		const bulletStep = lineStep * 0.95;
		const titleHeight = titleLines.length * lineStep;
		const bulletHeights = bulletGroups.map((lines) => lines.length * bulletStep);
		const totalHeight = titleHeight + linkHeight + bulletHeights.reduce((sum, h) => sum + h, 0);
		const minStartHeight =
			titleHeight + linkHeight + (bulletHeights[0] ?? 0) + (bulletHeights[1] ?? 0);
		return {
			contentOffset,
			effWidth,
			dateText,
			dateSize,
			titleLines,
			linkHref,
			linkLines,
			linkSize,
			linkLineStep,
			linkHeight,
			bulletIndent,
			bulletTextWidth,
			bulletGroups,
			bulletHeights,
			titleHeight,
			firstBulletHeight: bulletHeights[0] ?? 0,
			minStartHeight,
			totalHeight
		};
	}

	const maxAtomicSectionHeight = usablePageHeight * 0.28;
	const maxAtomicEntryHeight = usablePageHeight * 0.36;

	function drawEntriesBlock(
		entries: ResumeEntry[],
		startX: number,
		maxWidth: number,
		timelineSpine = false
	) {
		for (let idx = 0; idx < entries.length; idx++) {
			const m = measureEntryLayout(entries[idx], maxWidth, timelineSpine);
			const effStart = startX + m.contentOffset;

			if (m.totalHeight <= maxAtomicEntryHeight) {
				ensureSpace(m.totalHeight);
			} else if (m.minStartHeight <= usablePageHeight - 1) {
				ensureSpace(m.minStartHeight);
			} else if (m.titleHeight + m.firstBulletHeight <= usablePageHeight - 1) {
				ensureSpace(m.titleHeight + m.firstBulletHeight);
			} else {
				ensureSpace(Math.max(lineStep * 2.2, m.titleHeight));
			}

			const entryStartY = y;
			const entryStartPage = page;
			for (let l = 0; l < m.titleLines.length; l++) {
				ensureSpace(lineStep);
				y -= lineStep * 0.82;
				if (l === 0 && timelineSpine) {
					page.drawRectangle({
						x: startX + 1,
						y: y + basePt * 0.2,
						width: 4.5,
						height: 4.5,
						color: accent
					});
				}
				drawTokensLine(m.titleLines[l], hBundle, effStart, y, basePt * 1.02, ink);
				if (l === 0 && m.dateText) {
					page.drawText(m.dateText, {
						x: effStart + m.effWidth - bBundle.regular.widthOfTextAtSize(m.dateText, m.dateSize),
						y,
						size: m.dateSize,
						font: bBundle.regular,
						color: muted
					});
				}
				y -= lineStep * 0.18;
			}

			if (m.linkHref && m.linkLines.length > 0) {
				if (m.linkHeight <= usablePageHeight - 1) {
					ensureSpace(m.linkHeight);
				}
				for (const linkText of m.linkLines) {
					ensureSpace(m.linkLineStep);
					y -= lineStep * 0.78;
					const lw = bBundle.regular.widthOfTextAtSize(linkText, m.linkSize);
					page.drawText(linkText, {
						x: effStart,
						y,
						size: m.linkSize,
						font: bBundle.regular,
						color: accent
					});
					page.drawLine({
						start: { x: effStart, y: y - 1.5 },
						end: { x: effStart + lw, y: y - 1.5 },
						thickness: 0.5,
						color: accent
					});
					addUriAnnotation(doc, page, effStart, y - 2, lw, m.linkSize + 3, m.linkHref);
					y -= lineStep * 0.14;
				}
			}

			for (let bi = 0; bi < m.bulletGroups.length; bi++) {
				const lines = m.bulletGroups[bi];
				const bulletH = m.bulletHeights[bi];
				if (bulletH <= usablePageHeight - 1) {
					ensureSpace(bulletH);
				}
				for (let li = 0; li < lines.length; li++) {
					const isLast = li === lines.length - 1;
					ensureSpace(lineStep);
					y -= lineStep * 0.8;
					if (li === 0 && useBullets) {
						page.drawText('- ', {
							x: effStart + 1,
							y,
							size: basePt,
							font: bBundle.bold,
							color: accent
						});
					}
					drawTokensLine(lines[li], bBundle, effStart + m.bulletIndent, y, basePt, ink, {
						justifyWidth: justifyBody && !isLast ? m.bulletTextWidth : undefined
					});
					y -= lineStep * 0.15;
				}
			}

			// Spine only within the page the entry started on — never draw a
			// phantom line from a previous page's coordinates after a break.
			if (timelineSpine && page === entryStartPage && y < entryStartY - 6) {
				page.drawLine({
					start: { x: startX + 3.25, y: entryStartY - basePt * 0.6 },
					end: { x: startX + 3.25, y: y + 2 },
					thickness: 0.75,
					color: hairline
				});
			}

			if (idx < entries.length - 1) y -= itemGap;
		}
	}

	function measureSectionBody(
		sec: SectionKey,
		maxWidth: number
	): { bodyH: number; firstAtomicH: number } {
		const isTimeline = style.tpl === 'chrono' && (sec === 'experience' || sec === 'projects');

		const measureParagraphList = (raw: string) => {
			const lines = raw
				.split('\n')
				.map((l) => l.trimEnd())
				.filter((l) => l.trim().length > 0);
			let bodyH = 0;
			let firstAtomicH = 0;
			lines.forEach((line, idx) => {
				const h = measureParagraph(line, bBundle, basePt, maxWidth, 2).height;
				bodyH += h;
				if (idx === 0) firstAtomicH = h;
			});
			return { bodyH, firstAtomicH };
		};

		const measureEntries = (entries: ResumeEntry[]) => {
			let bodyH = 0;
			let firstAtomicH = 0;
			entries.forEach((entry, idx) => {
				const layout = measureEntryLayout(entry, maxWidth, isTimeline);
				bodyH += layout.totalHeight;
				if (idx === 0) {
					firstAtomicH =
						layout.totalHeight <= maxAtomicEntryHeight
							? layout.totalHeight
							: Math.min(layout.totalHeight, layout.minStartHeight);
				}
				if (idx < entries.length - 1) bodyH += itemGap;
			});
			return { bodyH, firstAtomicH };
		};

		if (sec === 'summary' || sec === 'skills') {
			return measureParagraphList(content[sec]);
		}
		if (sec === 'experience' || sec === 'projects' || sec === 'education') {
			return measureEntries(content[sec]);
		}
		const custom = findCustomSection(content, sec);
		if (!custom) return { bodyH: 0, firstAtomicH: 0 };
		if (custom.layout === 'entries') {
			return measureEntries(custom.entries);
		}
		if (custom.layout === 'list') {
			const items = custom.text
				.split('\n')
				.map((l) => l.trim().replace(/^(?:[-•]\s*|\*\s+)/, ''))
				.filter(Boolean);
			const bulletIndent = useBullets ? 12 : 0;
			const textWidth = maxWidth - bulletIndent;
			const bulletStep = lineStep * 0.95;
			let bodyH = 0;
			let firstAtomicH = 0;
			items.forEach((item, idx) => {
				const h =
					wrapRunsToLines(parseFormattedRuns(item), bBundle, basePt, textWidth).length * bulletStep;
				bodyH += h;
				if (idx === 0) firstAtomicH = h;
			});
			return { bodyH, firstAtomicH };
		}
		return measureParagraphList(custom.text);
	}

	function measureSectionHeader(secTitle: string) {
		if (style.tpl === 'swiss' || style.tpl === 'folio') {
			const railW = 112;
			const titleSize = basePt * 0.82;
			const labelLines = wrapRunsToLines(
				[{ text: secTitle, bold: true, italic: false }],
				hBundle,
				titleSize,
				railW
			);
			return {
				headerH: 4,
				swissLabelH: labelLines.length * titleSize * 1.2 + (style.tpl === 'folio' ? 6 : 0),
				labelLines,
				titleSize,
				railW
			};
		}
		if (style.tpl === 'sidebar') {
			return {
				headerH: basePt * 0.95 + 10,
				swissLabelH: 0,
				labelLines: [] as Array<StyledToken[]>,
				titleSize: basePt * 0.88,
				railW: 0
			};
		}
		if (style.tpl === 'compact' || style.tpl === 'verve') {
			return {
				headerH: basePt * 1.45 + 5,
				swissLabelH: 0,
				labelLines: [] as Array<StyledToken[]>,
				titleSize: basePt * 0.84,
				railW: 0
			};
		}
		if (style.tpl === 'minimal') {
			return {
				headerH: basePt * 1.1 + 6,
				swissLabelH: 0,
				labelLines: [] as Array<StyledToken[]>,
				titleSize: basePt * 0.86,
				railW: 0
			};
		}
		if (style.tpl === 'nordic' || style.tpl === 'chrono') {
			return {
				headerH: basePt * 1.15 + 6,
				swissLabelH: 0,
				labelLines: [] as Array<StyledToken[]>,
				titleSize: basePt * 0.82,
				railW: 0
			};
		}
		const hSize = fitFontSize(
			secTitle,
			hBundle.bold,
			style.tpl === 'monograph' ? basePt * 1.04 : basePt * 0.88,
			A4_WIDTH - marginX * 2
		);
		return {
			headerH: hSize * 1.15 + 4 + 5,
			swissLabelH: 0,
			labelLines: [] as Array<StyledToken[]>,
			titleSize: hSize,
			railW: 0
		};
	}

	function ensureSectionSpace(sec: SectionKey, secTitle: string, bodyMaxWidth: number) {
		const hdr = measureSectionHeader(secTitle);
		const body = measureSectionBody(sec, bodyMaxWidth);
		const isTwoCol = style.tpl === 'swiss' || style.tpl === 'folio';
		const totalSecH = isTwoCol
			? 4 + Math.max(body.bodyH, hdr.swissLabelH)
			: hdr.headerH + body.bodyH;
		const firstChunkH = isTwoCol
			? 4 + Math.max(body.firstAtomicH, hdr.swissLabelH)
			: hdr.headerH + body.firstAtomicH;

		if (totalSecH <= maxAtomicSectionHeight) {
			ensureSpace(totalSecH);
		} else if (firstChunkH <= usablePageHeight - 1) {
			ensureSpace(firstChunkH);
		} else {
			ensureSpace(hdr.headerH + lineStep * 3);
		}
		return hdr;
	}

	function drawSectionBody(sec: SectionKey, startX: number, maxWidth: number) {
		const isTimeline = style.tpl === 'chrono' && (sec === 'experience' || sec === 'projects');

		if (sec === 'summary' || sec === 'skills') {
			const lines = content[sec]
				.split('\n')
				.map((l) => l.trimEnd())
				.filter((l) => l.trim().length > 0);
			for (const line of lines) {
				drawParagraph(line, bBundle, startX, maxWidth, basePt, ink, {
					extraAfter: 2,
					justify: justifyBody
				});
			}
			return;
		}
		if (sec === 'experience' || sec === 'projects' || sec === 'education') {
			drawEntriesBlock(content[sec], startX, maxWidth, isTimeline);
			return;
		}
		const custom = findCustomSection(content, sec);
		if (!custom) return;
		if (custom.layout === 'entries') {
			drawEntriesBlock(custom.entries, startX, maxWidth, false);
		} else if (custom.layout === 'list') {
			const items = custom.text
				.split('\n')
				.map((l) => l.trim().replace(/^(?:[-•]\s*|\*\s+)/, ''))
				.filter(Boolean);
			const bulletIndent = useBullets ? 12 : 0;
			const textWidth = maxWidth - bulletIndent;
			for (const item of items) {
				const lines = wrapRunsToLines(parseFormattedRuns(item), bBundle, basePt, textWidth);
				const itemH = lines.length * lineStep * 0.95;
				if (itemH > 0 && itemH <= usablePageHeight - 1) {
					ensureSpace(itemH);
				}
				for (let i = 0; i < lines.length; i++) {
					const isLast = i === lines.length - 1;
					ensureSpace(lineStep);
					y -= lineStep * 0.8;
					if (i === 0 && useBullets) {
						page.drawText('- ', {
							x: startX + 1,
							y,
							size: basePt,
							font: bBundle.bold,
							color: accent
						});
					}
					drawTokensLine(lines[i], bBundle, startX + bulletIndent, y, basePt, ink, {
						justifyWidth: justifyBody && !isLast ? textWidth : undefined
					});
					y -= lineStep * 0.15;
				}
			}
		} else {
			const paras = custom.text
				.split('\n')
				.map((l) => l.trimEnd())
				.filter((l) => l.trim().length > 0);
			for (const p of paras) {
				drawParagraph(p, bBundle, startX, maxWidth, basePt, ink, {
					extraAfter: 2,
					justify: justifyBody
				});
			}
		}
	}

	const contentWidth = A4_WIDTH - marginX * 2;
	const nameStr = toWinAnsiSafe(content.name || 'Your Name');
	const roleStr = toWinAnsiSafe(content.role || '');

	// Render Header according to template (Meridian & Horizon never paint a heavy dark top bar)
	const isCenteredHeader =
		style.tpl === 'monograph' ||
		style.tpl === 'meridian' ||
		style.tpl === 'harvard' ||
		style.tpl === 'ledger' ||
		style.tpl === 'verve';

	if (style.tpl === 'executive' || style.tpl === 'horizon') {
		const isHorizon = style.tpl === 'horizon';
		const padX = isHorizon ? 14 : 0;
		const padTop = isHorizon ? 12 : 0;
		const bandInnerW = contentWidth - padX * 2;
		const rightW = bandInnerW * 0.36;
		const leftW = bandInnerW - rightW - 16;
		const nameSize = fitFontSize(nameStr, hBundle.bold, basePt * 2.1, leftW);
		const roleSize = roleStr.trim() ? fitFontSize(roleStr, hBundle.bold, basePt * 1.08, leftW) : 0;
		const cSize = basePt * 0.86;
		const wrappedRight: Array<{ text: string; href: string | null }> = [];
		for (const item of contactItems) {
			const safeLabel = toWinAnsiSafe(item.label.trim());
			if (!safeLabel) continue;
			const href = resolveContactItemHref(item);
			const wrapped = wrapRunsToLines(
				[{ text: safeLabel, bold: false, italic: false }],
				bBundle,
				cSize,
				rightW
			);
			for (const lineToks of wrapped) {
				wrappedRight.push({
					text: lineToks
						.map((t) => t.text + (t.spaceAfter ? ' ' : ''))
						.join('')
						.trimEnd(),
					href
				});
			}
		}

		const leftH = nameSize + (roleStr.trim() ? basePt * 1.35 : 0);
		const rightH = wrappedRight.length * basePt * 1.25;
		const headerContentH = Math.max(leftH, rightH);
		const headerTopY = y;

		if (isHorizon) {
			const boxH = headerContentH + padTop + 12;
			page.drawRectangle({
				x: marginX,
				y: headerTopY - boxH,
				width: contentWidth,
				height: boxH,
				color: softBand
			});
		}

		y -= padTop + nameSize;
		page.drawText(nameStr, {
			x: marginX + padX,
			y,
			size: nameSize,
			font: hBundle.bold,
			color: ink
		});
		if (roleStr.trim()) {
			y -= basePt * 1.35;
			page.drawText(roleStr, {
				x: marginX + padX,
				y,
				size: roleSize,
				font: hBundle.bold,
				color: accent
			});
		}
		const leftBottomY = y;

		let ry = headerTopY - padTop - basePt * 0.9;
		for (const rw of wrappedRight) {
			const w = bBundle.regular.widthOfTextAtSize(rw.text, cSize);
			const rx = marginX + contentWidth - padX - w;
			page.drawText(rw.text, {
				x: rx,
				y: ry,
				size: cSize,
				font: bBundle.regular,
				color: rw.href ? accent : muted
			});
			if (rw.href) addUriAnnotation(doc, page, rx, ry - 2, w, basePt + 2, rw.href);
			ry -= basePt * 1.25;
		}

		y = isHorizon ? headerTopY - (headerContentH + padTop + 12) : Math.min(leftBottomY, ry) - 8;
		page.drawLine({
			start: { x: marginX, y },
			end: { x: marginX + contentWidth, y },
			thickness: isHorizon ? 1.5 : 1.8,
			color: accent
		});
		if (!isHorizon) {
			y -= 3;
			page.drawLine({
				start: { x: marginX, y },
				end: { x: marginX + contentWidth, y },
				thickness: 0.6,
				color: ink
			});
		}
	} else {
		const hasLeftBar = style.tpl === 'swiss' || style.tpl === 'studio';
		const nameAvailW = hasLeftBar ? contentWidth - 12 : contentWidth;
		const nameSize = fitFontSize(
			nameStr,
			hBundle.bold,
			style.tpl === 'compact' ? basePt * 1.85 : basePt * 2.22,
			nameAvailW
		);
		y -= nameSize;
		const nameW = hBundle.bold.widthOfTextAtSize(nameStr, nameSize);
		const nameX = isCenteredHeader ? marginX + Math.max(0, (contentWidth - nameW) / 2) : marginX;
		const headX = hasLeftBar ? marginX + 12 : nameX;
		const headTopY = y + nameSize * 0.8;

		page.drawText(nameStr, {
			x: headX,
			y,
			size: nameSize,
			font: hBundle.bold,
			color: ink
		});

		if (roleStr.trim()) {
			y -= basePt * 1.35;
			const roleSize = fitFontSize(roleStr, hBundle.bold, basePt * 1.06, nameAvailW);
			const roleW = hBundle.bold.widthOfTextAtSize(roleStr, roleSize);
			const roleX = isCenteredHeader ? marginX + Math.max(0, (contentWidth - roleW) / 2) : headX;
			page.drawText(roleStr, { x: roleX, y, size: roleSize, font: hBundle.bold, color: accent });
		}

		drawContactFlow(
			hasLeftBar ? marginX + 12 : marginX,
			hasLeftBar ? contentWidth - 12 : contentWidth,
			isCenteredHeader
		);

		if (hasLeftBar) {
			page.drawRectangle({
				x: marginX,
				y: y - 2,
				width: 3.5,
				height: Math.max(20, headTopY - y + 4),
				color: accent
			});
		} else if (style.tpl === 'gazette' || style.tpl === 'ledger') {
			y -= 8;
			page.drawLine({
				start: { x: marginX, y },
				end: { x: marginX + contentWidth, y },
				thickness: style.tpl === 'ledger' ? 1.8 : 1.6,
				color: style.tpl === 'ledger' ? ink : accent
			});
			y -= 2.5;
			page.drawLine({
				start: { x: marginX, y },
				end: { x: marginX + contentWidth, y },
				thickness: 0.7,
				color: accent
			});
		} else {
			y -= 8;
			page.drawLine({
				start: { x: marginX, y },
				end: { x: marginX + contentWidth, y },
				thickness:
					style.tpl === 'atelier' ||
					style.tpl === 'harvard' ||
					style.tpl === 'cambridge' ||
					style.tpl === 'verve'
						? 1.6
						: 1,
				color:
					style.tpl === 'atelier' ||
					style.tpl === 'harvard' ||
					style.tpl === 'meridian' ||
					style.tpl === 'cambridge' ||
					style.tpl === 'verve'
						? accent
						: hairline
			});
		}
	}

	const orderedSections = getEffectiveSectionOrder(content, style.order).filter(
		(sec) => !style.off.includes(sec) && sectionHasContent(content, sec)
	);

	// Split Rail Sidebar vs Single / Swiss Rail Flows
	if (style.tpl === 'sidebar') {
		y -= secGap;
		const sideW = 165;
		const gutter = 22;
		const mainX = marginX + sideW + gutter;
		const mainW = contentWidth - sideW - gutter;
		const topBodyY = y;

		page.drawRectangle({
			x: marginX - 10,
			y: marginY - 10,
			width: sideW + 16,
			height: Math.max(100, topBodyY - marginY + 14),
			color: softBand
		});

		const sideKeys = orderedSections.filter((s) => s === 'skills' || s === 'education');
		const mainKeys = orderedSections.filter((s) => s !== 'skills' && s !== 'education');

		// Emit main column first for optimal top-to-bottom ATS reading flow, then side rail
		for (const sec of mainKeys) {
			const secTitle = toWinAnsiSafe(getSectionTitle(content, sec).toUpperCase());
			ensureSectionSpace(sec, secTitle, mainW);
			y -= basePt * 0.95;
			page.drawText(secTitle, {
				x: mainX,
				y,
				size: fitFontSize(secTitle, hBundle.bold, basePt * 0.88, mainW),
				font: hBundle.bold,
				color: accent
			});
			y -= 5;
			page.drawLine({
				start: { x: mainX, y },
				end: { x: mainX + mainW, y },
				thickness: 0.9,
				color: hairline
			});
			y -= 5;
			drawSectionBody(sec, mainX, mainW);
			y -= secGap;
		}

		// Draw sidebar skills/education on first page. Lines are pre-wrapped
		// into a flat list so anything that does not fit the rail is continued
		// (never silently dropped) after the main column at full width.
		interface RailLine {
			groupId: string;
			tokens: StyledToken[];
			bundle: FontBundle;
			size: number;
			color: RGB;
			before: number;
			after: number;
		}
		const buildRailLines = (sec: SectionKey): RailLine[] => {
			const out: RailLine[] = [];
			if (sec === 'skills') {
				const skillLines = content.skills.split('\n').filter((l) => l.trim());
				skillLines.forEach((line, sIdx) => {
					const wrapped = wrapRunsToLines(
						parseFormattedRuns(line),
						bBundle,
						basePt * 0.9,
						sideW - 6
					);
					wrapped.forEach((lt, li) => {
						out.push({
							groupId: `skill-${sIdx}`,
							tokens: lt,
							bundle: bBundle,
							size: basePt * 0.9,
							color: ink,
							before: lineStep * 0.82,
							after: li === wrapped.length - 1 ? 2 : 0
						});
					});
				});
			} else {
				for (const ed of content.education) {
					const gid = `edu-${ed.id}`;
					const startIdx = out.length;
					const hText = toWinAnsiSafe([ed.title, ed.subtitle].filter(Boolean).join(', '));
					for (const lt of wrapRunsToLines(
						[{ text: hText, bold: true, italic: false }],
						hBundle,
						basePt * 0.92,
						sideW - 6
					)) {
						out.push({
							tokens: lt,
							bundle: hBundle,
							groupId: gid,
							size: basePt * 0.92,
							color: ink,
							before: lineStep * 0.82,
							after: 0
						});
					}
					if (ed.dates.trim()) {
						out.push({
							tokens: [
								{
									text: toWinAnsiSafe(ed.dates),
									bold: false,
									italic: false,
									spaceAfter: false
								}
							],
							bundle: bBundle,
							groupId: gid,
							size: basePt * 0.8,
							color: muted,
							before: lineStep * 0.78,
							after: 0
						});
					}
					for (const b of ed.bullets) {
						if (!b.trim()) continue;
						const wrapped = wrapRunsToLines(
							parseFormattedRuns(b),
							bBundle,
							basePt * 0.84,
							sideW - 6
						);
						wrapped.forEach((lt, bi) => {
							const toks =
								bi === 0 && useBullets && lt.length > 0
									? [{ ...lt[0], text: `- ${lt[0].text}` }, ...lt.slice(1)]
									: lt;
							out.push({
								tokens: toks,
								bundle: bBundle,
								groupId: gid,
								size: basePt * 0.84,
								color: ink,
								before: lineStep * 0.8,
								after: 0
							});
						});
					}
					if (out.length > startIdx) out[out.length - 1].after = itemGap;
				}
			}
			return out;
		};

		const groupRailLines = (lines: RailLine[]) => {
			const groups: Array<{ groupId: string; lines: RailLine[]; height: number }> = [];
			for (const rl of lines) {
				const last = groups[groups.length - 1];
				const lineH = rl.before + rl.after;
				if (last && last.groupId === rl.groupId) {
					last.lines.push(rl);
					last.height += lineH;
				} else {
					groups.push({ groupId: rl.groupId, lines: [rl], height: lineH });
				}
			}
			return groups;
		};

		const firstPage = doc.getPage(0);
		page = firstPage;
		let sy = topBodyY - 6;
		const railLeftovers: Array<{ sec: SectionKey; lines: RailLine[] }> = [];

		for (const sec of sideKeys) {
			const allLines = buildRailLines(sec);
			if (allLines.length === 0) continue;
			const groups = groupRailLines(allLines);
			const railHeaderH = basePt * 1.45 + 4;
			const firstGroupH = groups[0]?.height ?? 0;

			if (sy - (railHeaderH + firstGroupH) < marginY + 14) {
				railLeftovers.push({ sec, lines: allLines });
				continue;
			}
			const title = toWinAnsiSafe(getSectionTitle(content, sec).toUpperCase());
			page.drawText(title, {
				x: marginX,
				y: sy - basePt,
				size: fitFontSize(title, hBundle.bold, basePt * 0.84, sideW - 6),
				font: hBundle.bold,
				color: accent
			});
			sy -= basePt * 1.45;
			page.drawLine({
				start: { x: marginX, y: sy + 2 },
				end: { x: marginX + sideW - 6, y: sy + 2 },
				thickness: 0.8,
				color: hairline
			});
			sy -= 4;

			let drawnGroups = 0;
			for (const grp of groups) {
				if (sy - grp.height < marginY + 14) break;
				for (const rl of grp.lines) {
					sy -= rl.before;
					drawTokensLine(rl.tokens, rl.bundle, marginX, sy, rl.size, rl.color);
					sy -= rl.after;
				}
				drawnGroups++;
			}
			if (drawnGroups < groups.length) {
				railLeftovers.push({
					sec,
					lines: groups.slice(drawnGroups).flatMap((g) => g.lines)
				});
			}
			sy -= secGap * 0.8;
		}

		// Continue rail overflow after the main column (last page), full width.
		if (railLeftovers.length > 0) {
			page = doc.getPage(doc.getPageCount() - 1);
			for (const left of railLeftovers) {
				const groups = groupRailLines(left.lines);
				const totalLeftH = basePt * 0.95 + 10 + groups.reduce((s, g) => s + g.height, 0);
				const firstLeftH = basePt * 0.95 + 10 + (groups[0]?.height ?? lineStep * 2);
				if (totalLeftH <= usablePageHeight - 1) {
					ensureSpace(totalLeftH);
				} else {
					ensureSpace(firstLeftH);
				}
				const contTitle = toWinAnsiSafe(getSectionTitle(content, left.sec).toUpperCase());
				y -= basePt * 0.95;
				page.drawText(contTitle, {
					x: marginX,
					y,
					size: fitFontSize(contTitle, hBundle.bold, basePt * 0.88, contentWidth),
					font: hBundle.bold,
					color: accent
				});
				y -= 5;
				page.drawLine({
					start: { x: marginX, y },
					end: { x: marginX + contentWidth, y },
					thickness: 0.9,
					color: hairline
				});
				y -= 5;
				for (const grp of groups) {
					if (grp.height <= usablePageHeight - 1) {
						ensureSpace(grp.height);
					}
					for (const rl of grp.lines) {
						ensureSpace(rl.before + rl.after);
						y -= rl.before;
						drawTokensLine(rl.tokens, rl.bundle, marginX, y, rl.size, rl.color);
						y -= rl.after;
					}
				}
				y -= secGap;
			}
		}
	} else {
		y -= secGap;
		for (const sec of orderedSections) {
			const secTitle = toWinAnsiSafe(
				style.tpl === 'monograph'
					? getSectionTitle(content, sec)
					: getSectionTitle(content, sec).toUpperCase()
			);
			const isTwoCol = style.tpl === 'swiss' || style.tpl === 'folio';
			const bodyMaxW = isTwoCol ? contentWidth - 112 - 14 : contentWidth;
			const hdr = ensureSectionSpace(sec, secTitle, bodyMaxW);

			if (isTwoCol) {
				const secStartPage = page;
				const secStartY = y;
				y -= 4;
				if (style.tpl === 'folio') {
					page.drawLine({
						start: { x: marginX, y: y + 4 },
						end: { x: marginX + hdr.railW, y: y + 4 },
						thickness: 1.8,
						color: accent
					});
					y -= 4;
				} else {
					page.drawLine({
						start: { x: marginX, y: y + 4 },
						end: { x: marginX + contentWidth, y: y + 4 },
						thickness: 0.7,
						color: hairline
					});
				}
				const mainX = marginX + hdr.railW + 14;
				const mainW = contentWidth - hdr.railW - 14;
				for (let li = 0; li < hdr.labelLines.length; li++) {
					drawTokensLine(
						hdr.labelLines[li],
						hBundle,
						marginX,
						y - hdr.titleSize * (1 + li * 1.2),
						hdr.titleSize,
						accent
					);
				}
				drawSectionBody(sec, mainX, mainW);
				if (page === secStartPage) {
					y = Math.min(y, secStartY - 4 - hdr.swissLabelH);
				}
				y -= secGap;
				continue;
			}

			if (style.tpl === 'compact' || style.tpl === 'verve') {
				const bandH = basePt * 1.45;
				const tagSize = fitFontSize(secTitle, hBundle.bold, basePt * 0.84, contentWidth - 20);
				const bandW =
					style.tpl === 'verve'
						? Math.min(contentWidth, hBundle.bold.widthOfTextAtSize(secTitle, tagSize) + 20)
						: contentWidth;
				y -= bandH;
				page.drawRectangle({ x: marginX, y, width: bandW, height: bandH, color: softBand });
				page.drawRectangle({ x: marginX, y, width: 3, height: bandH, color: accent });
				page.drawText(secTitle, {
					x: marginX + 8,
					y: y + basePt * 0.35,
					size: tagSize,
					font: hBundle.bold,
					color: accent
				});
				y -= 5;
			} else if (style.tpl === 'studio') {
				const hSize = fitFontSize(secTitle, hBundle.bold, basePt * 0.84, contentWidth - 16);
				y -= hSize * 1.15;
				page.drawRectangle({
					x: marginX,
					y: y + 1,
					width: 5,
					height: 5,
					color: accent
				});
				page.drawText(secTitle, {
					x: marginX + 10,
					y,
					size: hSize,
					font: hBundle.bold,
					color: ink
				});
				y -= 4;
				page.drawLine({
					start: { x: marginX, y },
					end: { x: marginX + contentWidth, y },
					thickness: 0.75,
					color: hairline
				});
				y -= 5;
			} else if (style.tpl === 'minimal') {
				y -= basePt * 1.1;
				page.drawRectangle({
					x: marginX,
					y: y - 1,
					width: 2.5,
					height: basePt * 0.95,
					color: accent
				});
				page.drawText(secTitle, {
					x: marginX + 8,
					y,
					size: fitFontSize(secTitle, hBundle.bold, basePt * 0.86, contentWidth - 16),
					font: hBundle.bold,
					color: ink
				});
				y -= 6;
			} else if (style.tpl === 'nordic' || style.tpl === 'chrono') {
				y -= basePt * 1.15;
				page.drawText(secTitle, {
					x: marginX,
					y,
					size: fitFontSize(secTitle, hBundle.bold, basePt * 0.82, contentWidth),
					font: hBundle.bold,
					color: accent
				});
				y -= 6;
			} else {
				const hSize = hdr.titleSize;
				y -= hSize * 1.15;
				page.drawText(secTitle, {
					x: marginX,
					y,
					size: hSize,
					font: hBundle.bold,
					color: style.tpl === 'ledger' ? ink : accent
				});
				y -= 4;
				page.drawLine({
					start: { x: marginX, y },
					end: { x: marginX + contentWidth, y },
					thickness: style.tpl === 'gazette' || style.tpl === 'harvard' ? 1.2 : 0.8,
					color: style.tpl === 'harvard' ? ink : style.tpl === 'ledger' ? accent : hairline
				});
				y -= 5;
			}

			drawSectionBody(sec, marginX, contentWidth);
			y -= secGap;
		}
	}

	// Rich, ATS-friendly metadata (kept in full Unicode — pdf-lib encodes
	// metadata strings as UTF-16BE when needed, unlike body WinAnsi text).
	// Note: pdf-lib's writer unconditionally rewrites Producer to
	// "pdf-lib (...)" at save time (updateInfoDict) — Creator carries our
	// branding; Producer-as-library-string is standard and ATS-neutral.
	const metaName = (content.name || snapshot.title || 'Resume').trim();
	const metaRole = (content.role || '').trim();
	doc.setTitle(metaRole ? `${metaName} — ${metaRole}` : metaName);
	doc.setAuthor(metaName);
	if (metaRole) doc.setSubject(metaRole);
	const keywordSet = new Set<string>();
	for (const t of (snapshot.tags || '').split(',')) {
		const kw = t.trim();
		if (kw) keywordSet.add(kw);
	}
	if (metaRole) keywordSet.add(metaRole);
	if (keywordSet.size > 0) doc.setKeywords([...keywordSet].slice(0, 20));
	doc.setCreator('Proofline');
	doc.setProducer('Proofline');
	const now = new Date();
	doc.setCreationDate(now);
	doc.setModificationDate(now);
	doc.catalog.set(PDFName.of('Lang'), PDFString.of('en-US'));

	const bytes = await doc.save();
	if (pdfByteCache.size >= PDF_CACHE_MAX) {
		const oldest = pdfByteCache.keys().next().value;
		if (oldest) pdfByteCache.delete(oldest);
	}
	pdfByteCache.set(cacheKey, bytes);
	return bytes;
}
