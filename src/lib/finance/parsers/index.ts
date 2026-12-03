import ExcelJS from "exceljs";
import { extractText } from "unpdf";
import { sha256Hex } from "@/lib/security/crypto";
import {
  normalizeDescription,
  sanitizeImportedText,
  type ValidatedImportFormat,
} from "@/lib/security/sanitize";
import { parseBRLToCents, todayYYYYMMDD } from "@/lib/utils";

export interface ParsedImportRow {
  tempId: string;
  date: string; // 'YYYY-MM-DD'
  referenceMonth: string; // 'YYYY-MM'
  description: string;
  normalizedDescription: string;
  amountCents: number; // sempre positivo
  type: "expense" | "income";
  paymentMethod: "pix" | "debit" | "boleto" | "cash" | "transfer" | "credit_card";
  isDuplicate: boolean;
  isInternalTransfer: boolean;
  detectedInstallmentNumber: number | null;
  detectedInstallmentTotal: number | null;
  projectRemainingInstallments: boolean;
  suggestedCategoryId: string | null;
  suggestedCategoryName: string | null;
  dedupHash: string;
}

const INTERNAL_TRANSFER_PATTERNS = [
  /PAGAMENTO\s*(DE\s*)?FATURA/i,
  /PGTO\s*FATURA/i,
  /FATURA\s*CARTAO/i,
  /PAGTO\s*CARTAO/i,
  /MESMA\s*TITULARIDADE/i,
  /TRANSF(ERENCIA)?\s*INTERNA/i,
  /APLICACAO\s*(CDB|RDB|TESOURO|POUPANCA)/i,
  /RESGATE\s*(CDB|RDB|TESOURO|POUPANCA)/i,
  /GUARDAR\s*DINHEIRO/i,
];

const BUILTIN_CATEGORY_KEYWORDS: Array<{ keywords: RegExp; categoryHint: string }> = [
  { keywords: /SUPERMERC|MERCADO|ATACAD|ASSAI|CARREFOUR|PAO DE ACUCAR|EXTRA|HORTIFRUTI|SACOLAO/i, categoryHint: "Mercado" },
  { keywords: /IFOOD|UBER EATS|RAPPI|RESTAURANTE|PIZZARIA|HAMBURGUER|PADARIA|CAFE|MCDONALD|BURGER KING|OUTBACK/i, categoryHint: "Delivery" },
  { keywords: /UBER|99APP|99POP|POSTO|COMBUSTIVEL|IPIRANGA|SHELL|PETROBRAS|ESTACIONAMENTO|SEM PARAR|CONECTCAR|METRO|BILHETE/i, categoryHint: "Transporte" },
  { keywords: /DROGASIL|DROGA RAIA|FARMACIA|PAGUE MENOS|PANVEL|LABORATORIO|CLINICA|HOSPITAL|MEDICO|ODONTO|UNIMED|AMIL|BRADESCO SAUDE/i, categoryHint: "Saúde" },
  { keywords: /ALUGUEL|CONDOMINIO|IPTU|IMOBILIARIA|QUINTOANDAR/i, categoryHint: "Moradia" },
  { keywords: /ENEL|LIGHT|CEMIG|CPFL|SABESP|COPASA|COMGAS|VIVO|CLARO|TIM|OI FIBRA|ENERGIA|AGUA|INTERNET/i, categoryHint: "Contas da Casa" },
  { keywords: /NETFLIX|SPOTIFY|DISNEY|AMAZON PRIME|HBO|MAX|YOUTUBE|CINEMA|INGRESSO|STEAM|PLAYSTATION/i, categoryHint: "Lazer" },
  { keywords: /PETZ|COBASI|PETLOVE|VETERINAR|PET SHOP|RACAO/i, categoryHint: "Pets" },
  { keywords: /FACULDADE|ESCOLA|CURSO|UDEMY|ALURA|LIVRARIA|AMAZON LIVROS/i, categoryHint: "Educação" },
  { keywords: /SALARIO|PAGAMENTO FOLHA|PROLABORE|REMUNERACAO/i, categoryHint: "Salário" },
];

export function detectInstallmentFromDescription(desc: string): {
  current: number | null;
  total: number | null;
  cleanBase: string;
} {
  // Ex: "LOJA X 02/10", "PARC 3/12", "MAGALU - 04/06", "PARCELA 2 DE 5"
  const slashMatch = desc.match(/(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\b/i);
  if (slashMatch) {
    const cur = Number(slashMatch[1]);
    const tot = Number(slashMatch[2]);
    if (cur >= 1 && tot >= 2 && tot <= 24 && cur <= tot) {
      const cleanBase = desc.replace(slashMatch[0], "").replace(/[-–—\s]+$/, "").trim();
      return { current: cur, total: tot, cleanBase: cleanBase || desc };
    }
  }

  const deMatch = desc.match(/parc(?:ela)?\.?\s*(\d{1,2})\s*de\s*(\d{1,2})\b/i);
  if (deMatch) {
    const cur = Number(deMatch[1]);
    const tot = Number(deMatch[2]);
    if (cur >= 1 && tot >= 2 && tot <= 24 && cur <= tot) {
      const cleanBase = desc.replace(deMatch[0], "").replace(/[-–—\s]+$/, "").trim();
      return { current: cur, total: tot, cleanBase: cleanBase || desc };
    }
  }

  return { current: null, total: null, cleanBase: desc };
}

export function isLikelyInternalTransfer(desc: string): boolean {
  const norm = normalizeDescription(desc);
  return INTERNAL_TRANSFER_PATTERNS.some((rx) => rx.test(norm));
}

function parseFlexibleDate(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;

  // YYYY-MM-DD
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`;
  }

  // DD/MM/YYYY ou DD-MM-YYYY
  const br = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (br) {
    const year = br[3].length === 2 ? `20${br[3]}` : br[3];
    const month = br[2].padStart(2, "0");
    const day = br[1].padStart(2, "0");
    if (Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${year}-${month}-${day}`;
    }
  }

  // OFX YYYYMMDD...
  const ofx = s.match(/^(\d{4})(\d{2})(\d{2})/);
  if (ofx) {
    return `${ofx[1]}-${ofx[2]}-${ofx[3]}`;
  }

  return null;
}

interface RawRow {
  date: string;
  description: string;
  signedAmountCents: number; // negativo = despesa, positivo = receita (exceto fatura cartao)
}

function parseOfxBuffer(buffer: Buffer): RawRow[] {
  const text = buffer.toString("utf8");
  const rows: RawRow[] = [];
  const blocks = text.split(/<STMTTRN>/i).slice(1);

  for (const block of blocks) {
    const endIdx = block.search(/<\/STMTTRN>/i);
    const body = endIdx >= 0 ? block.slice(0, endIdx) : block;

    const extractTag = (tag: string) => {
      const m = body.match(new RegExp(`<${tag}>([^<\\r\\n]+)`, "i"));
      return m ? m[1].trim() : "";
    };

    const rawDate = extractTag("DTPOSTED");
    const rawAmt = extractTag("TRNAMT");
    const memo = extractTag("MEMO") || extractTag("NAME") || "Lançamento OFX";

    const date = parseFlexibleDate(rawDate);
    if (!date || !rawAmt) continue;

    const amountVal = Number.parseFloat(rawAmt.replace(",", "."));
    if (Number.isNaN(amountVal) || amountVal === 0) continue;

    rows.push({
      date,
      description: sanitizeImportedText(memo),
      signedAmountCents: Math.round(amountVal * 100),
    });
  }

  return rows;
}

function splitCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseCsvBuffer(buffer: Buffer, isCreditCardBill: boolean): RawRow[] {
  // Suporta UTF-8 e ISO-8859-1 (comum em bancos brasileiros)
  let text = buffer.toString("utf8");
  if (text.includes("\uFFFD")) {
    text = buffer.toString("latin1");
  }

  const lines = text
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) return [];

  // Detecta delimitador (; comum no Brasil, ou , comum no Nubank/Inter)
  const sampleLine = lines[0] + "\n" + (lines[1] || "");
  const semiCount = (sampleLine.match(/;/g) || []).length;
  const commaCount = (sampleLine.match(/,/g) || []).length;
  const delimiter = semiCount >= commaCount ? ";" : ",";

  // Procura linha de cabecalho
  let headerIdx = 0;
  let dateCol = -1;
  let descCol = -1;
  let amountCol = -1;

  for (let i = 0; i < Math.min(lines.length, 10); i++) {
    const cols = splitCsvLine(lines[i], delimiter).map((c) => normalizeDescription(c));
    const dIdx = cols.findIndex((c) => /DATA|DATE|DT/.test(c));
    const tIdx = cols.findIndex((c) =>
      /DESCR|HISTORICO|ESTABELECIMENTO|TITULO|TITLE|LANCA|MEMO|NOME/.test(c)
    );
    const vIdx = cols.findIndex((c) => /VALOR|AMOUNT|QUANTIA|PRECO|DEBITO|CREDITO/.test(c));

    if (dIdx >= 0 && vIdx >= 0) {
      headerIdx = i;
      dateCol = dIdx;
      descCol = tIdx >= 0 ? tIdx : dIdx === 0 ? 1 : 0;
      amountCol = vIdx;
      break;
    }
  }

  // Fallback posicional se nao houver cabecalho explicito
  const startRow = dateCol >= 0 ? headerIdx + 1 : 0;
  if (dateCol < 0) {
    dateCol = 0;
    descCol = 1;
    amountCol = 2;
  }

  const rows: RawRow[] = [];
  for (let i = startRow; i < lines.length; i++) {
    const cols = splitCsvLine(lines[i], delimiter);
    if (cols.length <= Math.max(dateCol, descCol, amountCol)) continue;

    const date = parseFlexibleDate(cols[dateCol] || "");
    const rawDesc = cols[descCol] || "";
    const rawVal = cols[amountCol] || "";
    if (!date || !rawDesc || !rawVal) continue;

    let cents = parseBRLToCents(rawVal);
    if (cents === 0) continue;

    // Em faturas de cartao CSV (ex: Nubank), compras costumam vir positivas
    if (isCreditCardBill && cents > 0) {
      cents = -cents;
    }

    rows.push({
      date,
      description: sanitizeImportedText(rawDesc),
      signedAmountCents: cents,
    });
  }

  return rows;
}

async function parseXlsxBuffer(buffer: Buffer, isCreditCardBill: boolean): Promise<RawRow[]> {
  const workbook = new ExcelJS.Workbook();
  const arrayBuffer = buffer.buffer.slice(
    buffer.byteOffset,
    buffer.byteOffset + buffer.byteLength
  ) as ArrayBuffer;
  await workbook.xlsx.load(arrayBuffer);

  const sheet = workbook.worksheets[0];
  if (!sheet) return [];

  const matrix: string[][] = [];
  sheet.eachRow((row) => {
    const vals: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const val = cell.value;
      let str = "";
      if (val instanceof Date) {
        str = val.toISOString().slice(0, 10);
      } else if (typeof val === "object" && val && "result" in val) {
        str = String((val as { result: unknown }).result ?? "");
      } else {
        str = String(val ?? "");
      }
      vals[colNumber - 1] = str.trim();
    });
    if (vals.some((v) => v.length > 0)) {
      matrix.push(vals);
    }
  });

  if (matrix.length < 2) return [];

  let headerIdx = 0;
  let dateCol = 0;
  let descCol = 1;
  let amountCol = 2;

  for (let i = 0; i < Math.min(matrix.length, 10); i++) {
    const cols = matrix[i].map((c) => normalizeDescription(c || ""));
    const dIdx = cols.findIndex((c) => /DATA|DATE/.test(c));
    const tIdx = cols.findIndex((c) => /DESCR|HISTORICO|ESTABELECIMENTO|TITULO|MEMO/.test(c));
    const vIdx = cols.findIndex((c) => /VALOR|AMOUNT|PRECO/.test(c));
    if (dIdx >= 0 && vIdx >= 0) {
      headerIdx = i;
      dateCol = dIdx;
      descCol = tIdx >= 0 ? tIdx : 1;
      amountCol = vIdx;
      break;
    }
  }

  const rows: RawRow[] = [];
  for (let i = headerIdx + 1; i < matrix.length; i++) {
    const row = matrix[i];
    const date = parseFlexibleDate(row[dateCol] || "");
    const rawDesc = row[descCol] || "";
    const rawVal = row[amountCol] || "";
    if (!date || !rawDesc || !rawVal) continue;

    let cents = parseBRLToCents(rawVal);
    if (cents === 0) continue;
    if (isCreditCardBill && cents > 0) cents = -cents;

    rows.push({
      date,
      description: sanitizeImportedText(rawDesc),
      signedAmountCents: cents,
    });
  }

  return rows;
}

async function parsePdfBuffer(
  buffer: Buffer,
  isCreditCardBill: boolean,
  fallbackReferenceMonth?: string
): Promise<{ rows: RawRow[]; rawTextSample: string }> {
  const { text } = await extractText(new Uint8Array(buffer), { mergePages: true });
  const content = Array.isArray(text) ? text.join("\n") : String(text || "");
  const lines = content
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 4);

  const defaultYear =
    fallbackReferenceMonth?.slice(0, 4) || todayYYYYMMDD().slice(0, 4);

  const rows: RawRow[] = [];

  // Pattern 1: DD/MM/YYYY ou DD/MM seguido de descricao e valor BR (ex: "12/05 UBER TRIP 24,90")
  const lineRegex =
    /^(\d{2}\/\d{2}(?:\/\d{2,4})?)\s+(.{3,90}?)\s+(-?\s*(?:R\$\s*)?\d{1,3}(?:\.\d{3})*,\d{2})$/i;

  for (const line of lines) {
    const m = line.match(lineRegex);
    if (!m) continue;
    const rawDate = m[1].length === 5 ? `${m[1]}/${defaultYear}` : m[1];
    const date = parseFlexibleDate(rawDate);
    if (!date) continue;

    let cents = parseBRLToCents(m[3]);
    if (cents === 0) continue;
    if (isCreditCardBill && cents > 0) cents = -cents;

    rows.push({
      date,
      description: sanitizeImportedText(m[2]),
      signedAmountCents: cents,
    });
  }

  return { rows, rawTextSample: content.slice(0, 6000) };
}

export async function parseStatementFile(params: {
  format: ValidatedImportFormat;
  buffer: Buffer;
  workspaceId: string;
  targetCardId: string | null;
  referenceMonthOverride?: string | null;
  existingDedupHashes: Set<string>;
  categories: Array<{ id: string; name: string; type: string }>;
  rules: Array<{ patternNormalized: string; categoryId: string }>;
}): Promise<{ rows: ParsedImportRow[]; rawPdfText?: string }> {
  const isCard = Boolean(params.targetCardId);
  let rawRows: RawRow[] = [];
  let rawPdfText: string | undefined;

  if (params.format === "ofx") {
    rawRows = parseOfxBuffer(params.buffer);
  } else if (params.format === "csv") {
    rawRows = parseCsvBuffer(params.buffer, isCard);
  } else if (params.format === "xlsx") {
    rawRows = await parseXlsxBuffer(params.buffer, isCard);
  } else if (params.format === "pdf") {
    const pdfRes = await parsePdfBuffer(
      params.buffer,
      isCard,
      params.referenceMonthOverride ?? undefined
    );
    rawRows = pdfRes.rows;
    rawPdfText = pdfRes.rawTextSample;
  }

  const catById = new Map(params.categories.map((c) => [c.id, c]));
  const seenInBatch = new Set<string>();

  const enriched: ParsedImportRow[] = rawRows.slice(0, 500).map((r, idx) => {
    const type: "expense" | "income" = r.signedAmountCents < 0 ? "expense" : "income";
    const amountCents = Math.abs(r.signedAmountCents);
    const normalized = normalizeDescription(r.description);

    // Hash deterministico de deduplicacao (data + valor + descricao normalizada + conta/cartao)
    const dedupHash = sha256Hex(
      `${params.workspaceId}|${r.date}|${amountCents}|${normalized}|${
        params.targetCardId || "bank_account"
      }`
    );

    const isDuplicate =
      params.existingDedupHashes.has(dedupHash) || seenInBatch.has(dedupHash);
    seenInBatch.add(dedupHash);

    const inst = detectInstallmentFromDescription(r.description);
    const isInternalTransfer = isLikelyInternalTransfer(r.description);

    // Auto-categorizacao: 1) regras do workspace, 2) heuristicas BR
    let suggestedCategoryId: string | null = null;
    let suggestedCategoryName: string | null = null;

    const matchedRule = params.rules.find((rule) =>
      normalized.includes(rule.patternNormalized)
    );
    if (matchedRule) {
      const cat = catById.get(matchedRule.categoryId);
      if (cat) {
        suggestedCategoryId = cat.id;
        suggestedCategoryName = cat.name;
      }
    }

    if (!suggestedCategoryId) {
      for (const kw of BUILTIN_CATEGORY_KEYWORDS) {
        if (kw.keywords.test(normalized)) {
          const cat = params.categories.find(
            (c) =>
              c.type === type &&
              normalizeDescription(c.name).includes(normalizeDescription(kw.categoryHint))
          );
          if (cat) {
            suggestedCategoryId = cat.id;
            suggestedCategoryName = cat.name;
            break;
          }
        }
      }
    }

    return {
      tempId: `row-${idx}-${dedupHash.slice(0, 8)}`,
      date: r.date,
      referenceMonth: params.referenceMonthOverride || r.date.slice(0, 7),
      description: r.description,
      normalizedDescription: normalized,
      amountCents,
      type,
      paymentMethod: isCard ? "credit_card" : type === "income" ? "transfer" : "debit",
      isDuplicate,
      isInternalTransfer,
      detectedInstallmentNumber: inst.current,
      detectedInstallmentTotal: inst.total,
      projectRemainingInstallments: Boolean(
        inst.current && inst.total && inst.current < inst.total
      ),
      suggestedCategoryId,
      suggestedCategoryName,
      dedupHash,
    };
  });

  return { rows: enriched, rawPdfText };
}
