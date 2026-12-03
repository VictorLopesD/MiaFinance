export const MAX_IMPORT_FILE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ValidatedImportFormat = "ofx" | "csv" | "xlsx" | "pdf";

/**
 * Sanitiza strings contra CSV/Excel Formula Injection (=, +, -, @, tab, CR).
 */
export function sanitizeForSpreadsheetCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  const str = String(value).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "").trim();
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Normaliza descricao para deduplicacao deterministica e matching de regras.
 */
export function normalizeDescription(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Remove caracteres perigosos de controle em descricoes importadas.
 */
export function sanitizeImportedText(input: string, maxLen = 140): string {
  return input
    .replace(/<[^>]*>/g, "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLen);
}

/**
 * Valida tamanho, extensao e magic bytes reais do arquivo enviado.
 * Bloqueia executaveis, scripts e planilhas com macros VBA (.bin).
 */
export function validateUploadedFileBuffer(
  fileName: string,
  buffer: Buffer
): { ok: true; format: ValidatedImportFormat } | { ok: false; error: string } {
  if (buffer.length === 0) {
    return { ok: false, error: "O arquivo enviado está vazio." };
  }
  if (buffer.length > MAX_IMPORT_FILE_BYTES) {
    return { ok: false, error: "O arquivo excede o limite máximo de 5 MB." };
  }

  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";

  // Bloqueio explicito de executaveis (MZ/PE, ELF, Mach-O, scripts)
  const hex4 = buffer.subarray(0, 4).toString("hex").toLowerCase();
  if (
    hex4.startsWith("4d5a") || // Windows EXE/DLL (MZ)
    hex4 === "7f454c46" || // Linux ELF
    hex4 === "cafebabe" || // Java / Mach-O
    hex4 === "feedface" ||
    hex4 === "feedfacf"
  ) {
    return { ok: false, error: "Arquivo executável bloqueado por segurança." };
  }

  if (ext === "pdf") {
    const header = buffer.subarray(0, 5).toString("ascii");
    if (header !== "%PDF-") {
      return {
        ok: false,
        error: "Assinatura inválida: o arquivo não corresponde a um PDF válido.",
      };
    }
    return { ok: true, format: "pdf" };
  }

  if (ext === "xlsx") {
    // ZIP magic bytes: PK\x03\x04
    if (
      buffer[0] !== 0x50 ||
      buffer[1] !== 0x4b ||
      buffer[2] !== 0x03 ||
      buffer[3] !== 0x04
    ) {
      return {
        ok: false,
        error: "Assinatura inválida: o arquivo não é uma planilha XLSX válida.",
      };
    }
    // Bloqueia planilhas com macros VBA (vbaProject.bin embutido no ZIP)
    const rawLatin = buffer.toString("latin1").toLowerCase();
    if (rawLatin.includes("vbaproject.bin") || rawLatin.includes("xl/macrosheets")) {
      return {
        ok: false,
        error: "Planilhas com macros VBA são bloqueadas por segurança.",
      };
    }
    return { ok: true, format: "xlsx" };
  }

  if (ext === "ofx") {
    const headText = buffer.subarray(0, 2048).toString("utf8").toUpperCase();
    if (!headText.includes("OFXHEADER") && !headText.includes("<OFX")) {
      return {
        ok: false,
        error: "Conteúdo inválido: cabeçalho OFX não identificado.",
      };
    }
    return { ok: true, format: "ofx" };
  }

  if (ext === "csv" || ext === "txt") {
    // Rejeita binarios disfarcados de CSV (presenca de null bytes)
    if (buffer.includes(0x00)) {
      return {
        ok: false,
        error: "Arquivo binário disfarçado de CSV bloqueado por segurança.",
      };
    }
    const sample = buffer.subarray(0, 512).toString("utf8").trim().toLowerCase();
    if (sample.startsWith("<script") || sample.startsWith("<!doctype html") || sample.startsWith("<html")) {
      return {
        ok: false,
        error: "Conteúdo HTML/script não é permitido na importação CSV.",
      };
    }
    return { ok: true, format: "csv" };
  }

  return {
    ok: false,
    error: "Formato não suportado. Envie arquivos OFX, CSV, XLSX ou PDF.",
  };
}
