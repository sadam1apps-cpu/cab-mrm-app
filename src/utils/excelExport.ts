import type { AppLanguage } from '../i18n/translations';
import type { ReportChartSpec, StandardReportDocument } from './reportTemplates';

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = CRC_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

function buildZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    (((Math.max(1980, now.getFullYear()) - 1980) & 0x7f) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const data = entry.data;
    const crc = crc32(data);

    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint16(10, dosTime, true);
    lv.setUint16(12, dosDate, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    local.set(nameBytes, 30);

    localParts.push(local, data);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint16(12, dosTime, true);
    cv.setUint16(14, dosDate, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalSize = offset + centralSize + eocd.length;
  const result = new Uint8Array(totalSize);
  let pos = 0;
  for (const part of localParts) {
    result.set(part, pos);
    pos += part.length;
  }
  for (const part of centralParts) {
    result.set(part, pos);
    pos += part.length;
  }
  result.set(eocd, pos);
  return result;
}

function xmlEscape(val: string | number): string {
  const clean = String(val ?? '').replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
  return clean
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function colLetter(indexZeroBased: number): string {
  let n = indexZeroBased + 1;
  let letters = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    letters = String.fromCharCode(65 + rem) + letters;
    n = Math.floor((n - 1) / 26);
  }
  return letters;
}

function sanitizeSheetName(
  name: string,
  usedNames: Set<string>,
  lang: AppLanguage = 'en'
): string {
  let base = name.replace(/[\\/?*[\]:]/g, ' ').trim() || (lang === 'pt' ? 'Relatório' : 'Report');
  if (base.length > 31) base = base.slice(0, 31).trim();
  let candidate = base;
  let suffix = 2;
  while (usedNames.has(candidate.toLowerCase())) {
    const tag = ` (${suffix})`;
    candidate = `${base.slice(0, Math.max(1, 31 - tag.length))}${tag}`;
    suffix++;
  }
  usedNames.add(candidate.toLowerCase());
  return candidate;
}

function decodePngDataUrl(dataUrl: string | null): {
  bytes: Uint8Array;
  widthPx: number;
  heightPx: number;
} | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/png;base64,')) return null;
  try {
    const b64 = dataUrl.slice('data:image/png;base64,'.length);
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    // Verify PNG signature (89 50 4E 47) & IHDR width/height at bytes 16..24
    if (
      bytes.length < 24 ||
      bytes[0] !== 0x89 ||
      bytes[1] !== 0x50 ||
      bytes[2] !== 0x4e ||
      bytes[3] !== 0x47
    ) {
      return null;
    }
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const rawW = dv.getUint32(16, false) || 120;
    const rawH = dv.getUint32(20, false) || 48;
    const maxW = 128;
    const maxH = 54;
    const scale = Math.min(maxW / rawW, maxH / rawH, 1);
    return {
      bytes,
      widthPx: Math.max(24, Math.round(rawW * scale)),
      heightPx: Math.max(18, Math.round(rawH * scale)),
    };
  } catch {
    return null;
  }
}

function wrapLineCount(text: string | number, colWidth: number): number {
  const str = String(text ?? '');
  if (!str) return 1;
  const effectiveChars = Math.max(8, Math.floor(colWidth) - 3);
  const paragraphs = str.split(/\r?\n/);
  let total = 0;
  for (const para of paragraphs) {
    if (!para) {
      total += 1;
      continue;
    }
    const words = para.split(/\s+/);
    let currentLen = 0;
    let lines = 1;
    for (const word of words) {
      if (word.length > effectiveChars) {
        if (currentLen > 0) {
          lines += 1;
          currentLen = 0;
        }
        const chunks = Math.ceil(word.length / effectiveChars);
        lines += chunks - 1;
        currentLen = word.length % effectiveChars || effectiveChars;
      } else if (currentLen === 0) {
        currentLen = word.length;
      } else if (currentLen + 1 + word.length <= effectiveChars) {
        currentLen += 1 + word.length;
      } else {
        lines += 1;
        currentLen = word.length;
      }
    }
    total += lines;
  }
  return Math.max(1, total);
}

function buildStylesXml(): string {
  // Style IDs:
  // 0: Default
  // 1: Company / Organization Banner (13pt bold #0F172A)
  // 2: Report Title & Dept Subbanner (11pt bold #1D4ED8)
  // 3: Contact / Subtitle (9.5pt #475569)
  // 4: Metadata Label (9pt bold #475569, fill #F1F5F9, border)
  // 5: Metadata Value (9.5pt #0F172A, white fill, border, wrap)
  // 6: Table Header Left (10pt bold white, fill #0F172A, border, center vertical, indent 1)
  // 7: Table Header Right (10pt bold white, fill #0F172A, border, right aligned)
  // 8: Data Text Alt (10pt #1E293B, fill #F8FAFC, border, wrap, top aligned, indent 1)
  // 9: Data Text Std (10pt #1E293B, fill #FFFFFF, border, wrap, top aligned, indent 1)
  // 10: Data Num Alt (10pt #0F172A, fill #F8FAFC, border, right aligned, #,##0)
  // 11: Data Num Std (10pt #0F172A, fill #FFFFFF, border, right aligned, #,##0)
  // 12: Challenges / Remarks Text (10pt #1E293B, fill #FEFCE8, border, wrap, indent 1)
  // 13: KPI Label (9pt bold #475569, fill #F1F5F9, border, indent 1)
  // 14: KPI Value (11pt bold #0F172A, fill #F1F5F9, border, indent 1)
  // 15: Summary / Footer Note (9pt italic #64748B)
  // 16: Totals Row Text (10pt bold #0F172A, fill #E2E8F0, border, indent 1)
  // 17: Totals Row Numeric (10pt bold #0F172A, fill #E2E8F0, border, right aligned, #,##0)
  // 18: Section Heading (10.5pt bold #0F172A, bottom slate border)
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="8">
    <font><sz val="10"/><color rgb="FF1E293B"/><name val="Calibri"/></font>
    <font><b/><sz val="13"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><b/><sz val="11"/><color rgb="FF1D4ED8"/><name val="Calibri"/></font>
    <font><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="9"/><color rgb="FF475569"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>
    <font><b/><sz val="10"/><color rgb="FF0F172A"/><name val="Calibri"/></font>
    <font><i/><sz val="9"/><color rgb="FF64748B"/><name val="Calibri"/></font>
  </fonts>
  <fills count="7">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0F172A"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEFCE8"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="3">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FFCBD5E1"/></left>
      <right style="thin"><color rgb="FFCBD5E1"/></right>
      <top style="thin"><color rgb="FFCBD5E1"/></top>
      <bottom style="thin"><color rgb="FFCBD5E1"/></bottom>
      <diagonal/>
    </border>
    <border>
      <left/><right/><top/>
      <bottom style="medium"><color rgb="FF0F172A"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0"/>
  </cellStyleXfs>
  <cellXfs count="19">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment vertical="center"/></xf>
    <xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0" fontId="5" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1" indent="1"/></xf>
    <xf numFmtId="3" fontId="0" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="3" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="top"/></xf>
    <xf numFmtId="0" fontId="0" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="top" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="0" fontId="6" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1" indent="1"/></xf>
    <xf numFmtId="0" fontId="7" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="6" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" indent="1"/></xf>
    <xf numFmtId="3" fontId="6" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="right" vertical="center"/></xf>
    <xf numFmtId="0" fontId="6" fillId="0" borderId="2" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>
  </cellXfs>
</styleSheet>`;
}

function stringCell(ref: string, value: string | number, styleId: number): string {
  return `<c r="${ref}" t="inlineStr" s="${styleId}"><is><t>${xmlEscape(value)}</t></is></c>`;
}

function numberCell(ref: string, value: number, styleId: number): string {
  return `<c r="${ref}" t="n" s="${styleId}"><v>${Number.isFinite(value) ? value : 0}</v></c>`;
}

function formulaNumberCell(ref: string, formula: string, cachedValue: number, styleId: number): string {
  return `<c r="${ref}" t="n" s="${styleId}"><f>${xmlEscape(formula)}</f><v>${Number.isFinite(cachedValue) ? cachedValue : 0}</v></c>`;
}

interface ChartCellRange {
  sheetName: string;
  headerRow: number;
  startRow: number;
  endRow: number;
  anchorRow: number;
  anchorEndCol: number;
}

function buildChartXml(
  chart: ReportChartSpec,
  range: ChartCellRange,
  lang: AppLanguage = 'en'
): string {
  const safeCategories =
    chart.categories.length > 0
      ? chart.categories
      : [lang === 'pt' ? 'Sem Registos' : 'No Records'];
  const chartLang = lang === 'pt' ? 'pt-PT' : 'en-US';
  const quotedSheet = `'${range.sheetName.replace(/'/g, "''")}'`;
  const catRef = `${quotedSheet}!$A$${range.startRow}:$A$${range.endRow}`;

  const catCachePts = safeCategories
    .map((cat, idx) => `<c:pt idx="${idx}"><c:v>${xmlEscape(cat)}</c:v></c:pt>`)
    .join('');

  const seriesXml = chart.series
    .map((ser, sIdx) => {
      const col = colLetter(sIdx + 1);
      const nameRef = `${quotedSheet}!$${col}$${range.headerRow}`;
      const valRef = `${quotedSheet}!$${col}$${range.startRow}:$${col}$${range.endRow}`;
      const safeValues = chart.categories.length > 0 ? ser.values : [0];
      const numPts = safeValues
        .map((v, pIdx) => `<c:pt idx="${pIdx}"><c:v>${Number.isFinite(v) ? v : 0}</c:v></c:pt>`)
        .join('');

      return `
      <c:ser>
        <c:idx val="${sIdx}"/>
        <c:order val="${sIdx}"/>
        <c:tx>
          <c:strRef>
            <c:f>${xmlEscape(nameRef)}</c:f>
            <c:strCache>
              <c:ptCount val="1"/>
              <c:pt idx="0"><c:v>${xmlEscape(ser.name)}</c:v></c:pt>
            </c:strCache>
          </c:strRef>
        </c:tx>
        <c:spPr>
          <a:solidFill><a:srgbClr val="${ser.colorHex}"/></a:solidFill>
          <a:ln><a:noFill/></a:ln>
        </c:spPr>
        <c:invertIfNegative val="0"/>
        <c:cat>
          <c:strRef>
            <c:f>${xmlEscape(catRef)}</c:f>
            <c:strCache>
              <c:ptCount val="${safeCategories.length}"/>
              ${catCachePts}
            </c:strCache>
          </c:strRef>
        </c:cat>
        <c:val>
          <c:numRef>
            <c:f>${xmlEscape(valRef)}</c:f>
            <c:numCache>
              <c:formatCode>General</c:formatCode>
              <c:ptCount val="${safeValues.length}"/>
              ${numPts}
            </c:numCache>
          </c:numRef>
        </c:val>
      </c:ser>`;
    })
    .join('');

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<c:chartSpace xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <c:date1904 val="0"/>
  <c:lang val="${chartLang}"/>
  <c:roundedCorners val="0"/>
  <c:chart>
    <c:title>
      <c:tx>
        <c:rich>
          <a:bodyPr/>
          <a:lstStyle/>
          <a:p>
            <a:pPr><a:defRPr sz="1150" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:defRPr></a:pPr>
            <a:r>
              <a:rPr lang="${chartLang}" sz="1150" b="1"><a:solidFill><a:srgbClr val="0F172A"/></a:solidFill></a:rPr>
              <a:t>${xmlEscape(chart.title)}</a:t>
            </a:r>
          </a:p>
        </c:rich>
      </c:tx>
      <c:overlay val="0"/>
    </c:title>
    <c:autoTitleDeleted val="0"/>
    <c:plotArea>
      <c:layout/>
      <c:barChart>
        <c:barDir val="col"/>
        <c:grouping val="clustered"/>
        <c:varyColors val="0"/>
        ${seriesXml}
        <c:dLbls>
          <c:showLegendKey val="0"/>
          <c:showVal val="1"/>
          <c:showCatName val="0"/>
          <c:showSerName val="0"/>
          <c:showPercent val="0"/>
          <c:showBubbleSize val="0"/>
        </c:dLbls>
        <c:gapWidth val="120"/>
        <c:axId val="1001"/>
        <c:axId val="1002"/>
      </c:barChart>
      <c:catAx>
        <c:axId val="1001"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="b"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln></c:spPr>
        <c:crossAx val="1002"/>
        <c:crosses val="autoZero"/>
        <c:auto val="1"/>
        <c:lblAlgn val="ctr"/>
        <c:lblOffset val="100"/>
      </c:catAx>
      <c:valAx>
        <c:axId val="1002"/>
        <c:scaling><c:orientation val="minMax"/></c:scaling>
        <c:delete val="0"/>
        <c:axPos val="l"/>
        <c:majorGridlines>
          <c:spPr><a:ln><a:solidFill><a:srgbClr val="E2E8F0"/></a:solidFill></a:ln></c:spPr>
        </c:majorGridlines>
        <c:numFmt formatCode="General" sourceLinked="0"/>
        <c:majorTickMark val="none"/>
        <c:minorTickMark val="none"/>
        <c:tickLblPos val="nextTo"/>
        <c:spPr><a:ln><a:noFill/></a:ln></c:spPr>
        <c:crossAx val="1001"/>
        <c:crosses val="autoZero"/>
        <c:crossBetween val="between"/>
      </c:valAx>
    </c:plotArea>
    <c:legend>
      <c:legendPos val="t"/>
      <c:overlay val="0"/>
    </c:legend>
    <c:plotVisOnly val="1"/>
    <c:dispBlanksAs val="gap"/>
  </c:chart>
  <c:spPr>
    <a:solidFill><a:srgbClr val="FFFFFF"/></a:solidFill>
    <a:ln w="9525"><a:solidFill><a:srgbClr val="CBD5E1"/></a:solidFill></a:ln>
  </c:spPr>
</c:chartSpace>`;
}

function buildDrawingXml(
  chartRelId: string,
  chartRange: ChartCellRange,
  logoRelId: string | null,
  logoDims: { widthPx: number; heightPx: number } | null
): string {
  const logoAnchor =
    logoRelId && logoDims
      ? `
  <xdr:oneCellAnchor>
    <xdr:from>
      <xdr:col>0</xdr:col>
      <xdr:colOff>57150</xdr:colOff>
      <xdr:row>0</xdr:row>
      <xdr:rowOff>57150</xdr:rowOff>
    </xdr:from>
    <xdr:ext cx="${logoDims.widthPx * 9525}" cy="${logoDims.heightPx * 9525}"/>
    <xdr:pic>
      <xdr:nvPicPr>
        <xdr:cNvPr id="1" name="CompanyLogo"/>
        <xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr>
      </xdr:nvPicPr>
      <xdr:blipFill>
        <a:blip r:embed="${logoRelId}"/>
        <a:stretch><a:fillRect/></a:stretch>
      </xdr:blipFill>
      <xdr:spPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="${logoDims.widthPx * 9525}" cy="${logoDims.heightPx * 9525}"/>
        </a:xfrm>
        <a:prstGeom prst="rect"><a:avLst/></a:prstGeom>
      </xdr:spPr>
    </xdr:pic>
    <xdr:clientData/>
  </xdr:oneCellAnchor>`
      : '';

  const startRowZero = chartRange.anchorRow - 1;
  const endRowZero = startRowZero + 16;

  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:c="http://schemas.openxmlformats.org/drawingml/2006/chart">
  ${logoAnchor}
  <xdr:twoCellAnchor>
    <xdr:from>
      <xdr:col>0</xdr:col>
      <xdr:colOff>0</xdr:colOff>
      <xdr:row>${startRowZero}</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:from>
    <xdr:to>
      <xdr:col>${chartRange.anchorEndCol}</xdr:col>
      <xdr:colOff>0</xdr:colOff>
      <xdr:row>${endRowZero}</xdr:row>
      <xdr:rowOff>0</xdr:rowOff>
    </xdr:to>
    <xdr:graphicFrame macro="">
      <xdr:nvGraphicFramePr>
        <xdr:cNvPr id="2" name="ReportChart"/>
        <xdr:cNvGraphicFramePr/>
      </xdr:nvGraphicFramePr>
      <xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm>
      <a:graphic>
        <a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/chart">
          <c:chart r:id="${chartRelId}"/>
        </a:graphicData>
      </a:graphic>
    </xdr:graphicFrame>
    <xdr:clientData/>
  </xdr:twoCellAnchor>
</xdr:wsDr>`;
}

interface BuiltWorksheetResult {
  sheetXml: string;
  chartRange: ChartCellRange;
}

function buildWorksheetXml(
  report: StandardReportDocument,
  sheetName: string,
  hasLogo: boolean,
  hasDrawing: boolean,
  lang: AppLanguage = 'en'
): BuiltWorksheetResult {
  const totalCols = Math.max(report.headers.length, 6);
  const lastCol = colLetter(totalCols - 1);
  const numericSet = new Set(report.numericColumns);
  const sumSet = new Set(report.sumColumns);
  const merges: string[] = [];
  const rowXml: string[] = [];

  // Calculate optimal column widths across table headers, rows, KPIs, and chart table
  const colWidths: number[] = Array.from({ length: totalCols }, (_, cIdx) => {
    let maxLen = 14;
    if (cIdx === 0 && hasLogo) {
      maxLen = 22; // Room for embedded PNG logo without crowding text
    }
    const hdr = report.headers[cIdx];
    if (hdr) {
      maxLen = Math.max(maxLen, hdr.length + 5);
    }
    for (const row of report.rows) {
      const val = String(row[cIdx] ?? '');
      maxLen = Math.max(maxLen, Math.min(50, val.length + 4));
    }
    if (cIdx === 0) {
      for (const cat of report.chart.categories) {
        maxLen = Math.max(maxLen, Math.min(36, cat.length + 5));
      }
    } else if (cIdx - 1 < report.chart.series.length) {
      const ser = report.chart.series[cIdx - 1];
      maxLen = Math.max(maxLen, ser.name.length + 5);
    }
    if (cIdx < report.metrics.length) {
      maxLen = Math.max(
        maxLen,
        report.metrics[cIdx].label.length + 4,
        report.metrics[cIdx].value.length + 4
      );
    }
    return Math.min(52, maxLen);
  });

  let rowNum = 1;
  const headerStartColIdx = hasLogo ? 1 : 0;
  const headerStartCol = colLetter(headerStartColIdx);

  // Row 1: Company Name Banner
  rowXml.push(
    `<row r="${rowNum}" ht="24" customHeight="1">${stringCell(
      `${headerStartCol}${rowNum}`,
      report.companyName,
      1
    )}</row>`
  );
  merges.push(`${headerStartCol}${rowNum}:${lastCol}${rowNum}`);
  rowNum++;

  // Row 2: Department & Report Title
  rowXml.push(
    `<row r="${rowNum}" ht="22" customHeight="1">${stringCell(
      `${headerStartCol}${rowNum}`,
      `${report.department} · ${report.title}`,
      2
    )}</row>`
  );
  merges.push(`${headerStartCol}${rowNum}:${lastCol}${rowNum}`);
  rowNum++;

  // Row 3: Contact Info (or spacing row under logo)
  if (report.contactInfo) {
    rowXml.push(
      `<row r="${rowNum}" ht="18" customHeight="1">${stringCell(
        `${headerStartCol}${rowNum}`,
        report.contactInfo,
        3
      )}</row>`
    );
    merges.push(`${headerStartCol}${rowNum}:${lastCol}${rowNum}`);
    rowNum++;
  } else if (hasLogo) {
    rowXml.push(`<row r="${rowNum}" ht="14" customHeight="1"></row>`);
    rowNum++;
  }

  // Metadata Grid (3 clean rows × 2 pairs, spanning full table width)
  const metaPairs: [string, string, string, string][] =
    lang === 'pt'
      ? [
          ['Referência', report.code, 'Data do Relatório', report.reportDate],
          ['Período', report.period, 'Gerado em', report.generatedAt],
          ['Elaborado por', report.preparedBy, 'Organização', report.companyName],
        ]
      : [
          ['Reference', report.code, 'Report Date', report.reportDate],
          ['Period', report.period, 'Generated', report.generatedAt],
          ['Prepared By', report.preparedBy, 'Organization', report.companyName],
        ];
  const leftValEndIdx = Math.max(1, Math.floor(totalCols / 2) - 1);
  const rightLabelIdx = leftValEndIdx + 1;
  const rightValStartIdx = rightLabelIdx + 1;

  for (const [l1, v1, l2, v2] of metaPairs) {
    const cells: string[] = [
      stringCell(`A${rowNum}`, l1, 4),
      stringCell(`B${rowNum}`, v1, 5),
      stringCell(`${colLetter(rightLabelIdx)}${rowNum}`, l2, 4),
      stringCell(`${colLetter(rightValStartIdx)}${rowNum}`, v2, 5),
    ];
    if (leftValEndIdx > 1) {
      merges.push(`B${rowNum}:${colLetter(leftValEndIdx)}${rowNum}`);
    }
    if (totalCols - 1 > rightValStartIdx) {
      merges.push(`${colLetter(rightValStartIdx)}${rowNum}:${lastCol}${rowNum}`);
    }
    rowXml.push(`<row r="${rowNum}" ht="21" customHeight="1">${cells.join('')}</row>`);
    rowNum++;
  }

  // Optional Challenges & Remarks Block
  if (report.challengesRemarks.trim()) {
    const text = report.challengesRemarks.trim();
    const combinedRightWidth = colWidths.slice(1).reduce((a, b) => a + b, 0);
    const lines = wrapLineCount(text, Math.max(40, combinedRightWidth));
    const height = Math.max(24, Math.min(140, 10 + lines * 15));
    rowXml.push(
      `<row r="${rowNum}" ht="${height}" customHeight="1">${stringCell(
        `A${rowNum}`,
        lang === 'pt' ? 'Desafios / Observações' : 'Challenges / Remarks',
        4
      )}${stringCell(`B${rowNum}`, text, 12)}</row>`
    );
    merges.push(`B${rowNum}:${lastCol}${rowNum}`);
    rowNum++;
  }

  // Blank spacer
  rowXml.push(`<row r="${rowNum}" ht="10" customHeight="1"></row>`);
  rowNum++;

  // KPI Summary Strip (4 proportional blocks spanning full table width A..lastCol)
  const metricCount = Math.max(1, report.metrics.length);
  const kpiLabelCells: string[] = [];
  const kpiValueCells: string[] = [];
  let cursorCol = 0;
  const baseSpan = Math.floor(totalCols / metricCount);
  const extraCols = totalCols % metricCount;

  report.metrics.forEach((m, idx) => {
    const span = baseSpan + (idx < extraCols ? 1 : 0);
    const startCol = cursorCol;
    const endCol = cursorCol + Math.max(1, span) - 1;
    const startRef = colLetter(startCol);
    const endRef = colLetter(endCol);

    kpiLabelCells.push(stringCell(`${startRef}${rowNum}`, m.label, 13));
    kpiValueCells.push(stringCell(`${startRef}${rowNum + 1}`, m.value, 14));

    if (endCol > startCol) {
      merges.push(`${startRef}${rowNum}:${endRef}${rowNum}`);
      merges.push(`${startRef}${rowNum + 1}:${endRef}${rowNum + 1}`);
    }
    cursorCol = endCol + 1;
  });

  rowXml.push(`<row r="${rowNum}" ht="19" customHeight="1">${kpiLabelCells.join('')}</row>`);
  rowNum++;
  rowXml.push(`<row r="${rowNum}" ht="24" customHeight="1">${kpiValueCells.join('')}</row>`);
  rowNum++;

  // Blank spacer
  rowXml.push(`<row r="${rowNum}" ht="12" customHeight="1"></row>`);
  rowNum++;

  // Data Table Header
  const tableHeaderRow = rowNum;
  const headerMaxLines = Math.max(
    ...report.headers.map((h, idx) => wrapLineCount(h, colWidths[idx] ?? 14)),
    1
  );
  const headerCells = report.headers.map((h, cIdx) =>
    stringCell(`${colLetter(cIdx)}${rowNum}`, h, numericSet.has(cIdx) ? 7 : 6)
  );
  rowXml.push(
    `<row r="${rowNum}" ht="${Math.max(24, 10 + headerMaxLines * 14)}" customHeight="1">${headerCells.join('')}</row>`
  );
  rowNum++;

  // Main Data Rows (dynamic exact wrapped height)
  const dataStartRow = rowNum;
  report.rows.forEach((row, rIdx) => {
    const isAlt = rIdx % 2 === 1;
    let maxLines = 1;
    const cells = report.headers.map((_, cIdx) => {
      const raw = row[cIdx] ?? '';
      const ref = `${colLetter(cIdx)}${rowNum}`;
      const isNum = numericSet.has(cIdx) && typeof raw === 'number';
      if (isNum) {
        return numberCell(ref, raw, isAlt ? 10 : 11);
      }
      maxLines = Math.max(maxLines, wrapLineCount(raw, colWidths[cIdx] ?? 14));
      return stringCell(ref, raw, isAlt ? 8 : 9);
    });
    const rowHeight = Math.max(21, Math.min(160, 8 + maxLines * 14.5));
    rowXml.push(`<row r="${rowNum}" ht="${rowHeight}" customHeight="1">${cells.join('')}</row>`);
    rowNum++;
  });
  const dataEndRow = rowNum - 1;

  // Totals Row if numeric columns have summable metrics
  if (report.rows.length > 0 && sumSet.size > 0) {
    const totalCells = report.headers.map((_, cIdx) => {
      const ref = `${colLetter(cIdx)}${rowNum}`;
      if (cIdx === 0) {
        return stringCell(ref, 'Total', 16);
      }
      if (sumSet.has(cIdx)) {
        const col = colLetter(cIdx);
        const sumVal = report.rows.reduce((acc, r) => acc + (Number(r[cIdx]) || 0), 0);
        return formulaNumberCell(ref, `SUM(${col}${dataStartRow}:${col}${dataEndRow})`, sumVal, 17);
      }
      return stringCell(ref, '', 16);
    });
    rowXml.push(`<row r="${rowNum}" ht="22" customHeight="1">${totalCells.join('')}</row>`);
    rowNum++;
  }

  // Blank spacer before Graph Data & Chart
  rowXml.push(`<row r="${rowNum}" ht="14" customHeight="1"></row>`);
  rowNum++;

  // Section Header for Graphical Indicator Summary
  rowXml.push(
    `<row r="${rowNum}" ht="22" customHeight="1">${stringCell(
      `A${rowNum}`,
      `${lang === 'pt' ? 'Análise Gráfica' : 'Visual Analytics'} — ${report.chart.title}`,
      18
    )}</row>`
  );
  merges.push(`A${rowNum}:${lastCol}${rowNum}`);
  rowNum++;

  // Chart Data Mini-Table (referenced directly by native Excel chart)
  const chartHeaderRow = rowNum;
  const chartHdrCells = [
    stringCell(`A${rowNum}`, report.chart.categoryHeader, 6),
    ...report.chart.series.map((s, idx) =>
      stringCell(`${colLetter(idx + 1)}${rowNum}`, s.name, 7)
    ),
  ];
  rowXml.push(`<row r="${rowNum}" ht="22" customHeight="1">${chartHdrCells.join('')}</row>`);
  rowNum++;

  const chartDataStartRow = rowNum;
  const chartCategories =
    report.chart.categories.length > 0
      ? report.chart.categories
      : [lang === 'pt' ? 'Sem Registos' : 'No Records'];
  chartCategories.forEach((cat, cIdx) => {
    const isAlt = cIdx % 2 === 1;
    const rowCells = [
      stringCell(`A${rowNum}`, cat, isAlt ? 8 : 9),
      ...report.chart.series.map((ser, sIdx) =>
        numberCell(
          `${colLetter(sIdx + 1)}${rowNum}`,
          report.chart.categories.length > 0 ? (ser.values[cIdx] ?? 0) : 0,
          isAlt ? 10 : 11
        )
      ),
    ];
    rowXml.push(`<row r="${rowNum}" ht="20" customHeight="1">${rowCells.join('')}</row>`);
    rowNum++;
  });
  const chartDataEndRow = rowNum - 1;

  // Spacer + Chart Anchor Row (leaves clean gap below summary table)
  rowXml.push(`<row r="${rowNum}" ht="12" customHeight="1"></row>`);
  rowNum++;
  const chartAnchorRow = rowNum;

  // Footer note placed cleanly beneath the 16-row chart area
  const footerRowNum = chartAnchorRow + 17;
  rowXml.push(
    `<row r="${footerRowNum}" ht="18" customHeight="1">${stringCell(
      `A${footerRowNum}`,
      `${report.summaryNote} · ${report.code}`,
      15
    )}</row>`
  );
  merges.push(`A${footerRowNum}:${lastCol}${footerRowNum}`);

  const colsXml = colWidths
    .map(
      (w, idx) =>
        `<col min="${idx + 1}" max="${idx + 1}" width="${w}" customWidth="1"/>`
    )
    .join('');

  const mergesXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges
          .map((ref) => `<mergeCell ref="${ref}"/>`)
          .join('')}</mergeCells>`
      : '';

  const freezePaneRow = tableHeaderRow;

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>
  <sheetViews>
    <sheetView workbookViewId="0" showGridLines="1">
      <pane ySplit="${freezePaneRow}" topLeftCell="A${freezePaneRow + 1}" activePane="bottomLeft" state="frozen"/>
    </sheetView>
  </sheetViews>
  <sheetFormatPr defaultRowHeight="20"/>
  <cols>${colsXml}</cols>
  <sheetData>${rowXml.join('')}</sheetData>
  ${mergesXml}
  <pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0" paperSize="9"/>
  ${hasDrawing ? '<drawing r:id="rId1"/>' : ''}
</worksheet>`;

  return {
    sheetXml,
    chartRange: {
      sheetName,
      headerRow: chartHeaderRow,
      startRow: chartDataStartRow,
      endRow: chartDataEndRow,
      anchorRow: chartAnchorRow,
      anchorEndCol: Math.min(totalCols - 1, 6),
    },
  };
}

export function buildExcelWorkbookBytes(
  reports: StandardReportDocument[],
  sheetLabels: string[],
  lang: AppLanguage = 'en'
): Uint8Array {
  const encoder = new TextEncoder();
  const usedNames = new Set<string>();
  const normalizedNames = reports.map((r, idx) =>
    sanitizeSheetName(sheetLabels[idx] || r.title, usedNames, lang)
  );

  const logoDecoded = decodePngDataUrl(reports[0]?.logoDataUrl ?? null);
  const hasLogo = Boolean(logoDecoded);

  const entries: ZipEntry[] = [];
  const worksheetOverrides: string[] = [];
  const drawingOverrides: string[] = [];
  const chartOverrides: string[] = [];

  if (logoDecoded) {
    entries.push({ name: 'xl/media/logo1.png', data: logoDecoded.bytes });
  }

  reports.forEach((rep, idx) => {
    const sheetNum = idx + 1;
    const sheetName = normalizedNames[idx];
    const built = buildWorksheetXml(rep, sheetName, hasLogo, true, lang);

    entries.push({
      name: `xl/worksheets/sheet${sheetNum}.xml`,
      data: encoder.encode(built.sheetXml),
    });

    const sheetRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing${sheetNum}.xml"/>
</Relationships>`;
    entries.push({
      name: `xl/worksheets/_rels/sheet${sheetNum}.xml.rels`,
      data: encoder.encode(sheetRelsXml),
    });

    const chartXml = buildChartXml(rep.chart, built.chartRange, lang);
    entries.push({
      name: `xl/charts/chart${sheetNum}.xml`,
      data: encoder.encode(chartXml),
    });

    const drawingRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdChart" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/chart" Target="../charts/chart${sheetNum}.xml"/>
  ${
    hasLogo
      ? '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo1.png"/>'
      : ''
  }
</Relationships>`;
    entries.push({
      name: `xl/drawings/_rels/drawing${sheetNum}.xml.rels`,
      data: encoder.encode(drawingRelsXml),
    });

    const drawingXml = buildDrawingXml(
      'rIdChart',
      built.chartRange,
      hasLogo ? 'rIdLogo' : null,
      logoDecoded ? { widthPx: logoDecoded.widthPx, heightPx: logoDecoded.heightPx } : null
    );
    entries.push({
      name: `xl/drawings/drawing${sheetNum}.xml`,
      data: encoder.encode(drawingXml),
    });

    worksheetOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
    drawingOverrides.push(
      `<Override PartName="/xl/drawings/drawing${sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>`
    );
    chartOverrides.push(
      `<Override PartName="/xl/charts/chart${sheetNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.chart+xml"/>`
    );
  });

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasLogo ? '<Default Extension="png" ContentType="image/png"/>' : ''}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${worksheetOverrides.join('\n  ')}
  ${drawingOverrides.join('\n  ')}
  ${chartOverrides.join('\n  ')}
</Types>`;

  const rootRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`;

  const sheetDefs = normalizedNames
    .map(
      (name, idx) =>
        `<sheet name="${xmlEscape(name)}" sheetId="${idx + 1}" r:id="rId${idx + 1}"/>`
    )
    .join('');

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>${sheetDefs}</sheets>
</workbook>`;

  const sheetRels = reports
    .map(
      (_, idx) =>
        `<Relationship Id="rId${idx + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx + 1}.xml"/>`
    )
    .join('');

  const workbookRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${sheetRels}
  <Relationship Id="rId${reports.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`;

  entries.push(
    { name: '[Content_Types].xml', data: encoder.encode(contentTypesXml) },
    { name: '_rels/.rels', data: encoder.encode(rootRelsXml) },
    { name: 'xl/workbook.xml', data: encoder.encode(workbookXml) },
    { name: 'xl/_rels/workbook.xml.rels', data: encoder.encode(workbookRelsXml) },
    { name: 'xl/styles.xml', data: encoder.encode(buildStylesXml()) }
  );

  return buildZip(entries);
}

export function downloadExcelWorkbook(
  filename: string,
  reports: StandardReportDocument[],
  sheetLabels: string[],
  lang: AppLanguage = 'en'
): void {
  const bytes = buildExcelWorkbookBytes(reports, sheetLabels, lang);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename.endsWith('.xlsx') ? filename : `${filename}.xlsx`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
