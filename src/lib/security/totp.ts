import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import crypto from "crypto";
import { sha256Hex } from "./crypto";

export function generateTotpSetup(email: string) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = new OTPAuth.TOTP({
    issuer: "MiaFinance",
    label: email,
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret,
  });

  return {
    secretBase32: secret.base32,
    otpauthUrl: totp.toString(),
  };
}

export async function generateQrCodeDataUrl(otpauthUrl: string): Promise<string> {
  return await QRCode.toDataURL(otpauthUrl, {
    margin: 2,
    width: 220,
    color: {
      dark: "#064e3b",
      light: "#ffffff",
    },
  });
}

export function verifyTotpCode(secretBase32: string, code: string): boolean {
  const cleaned = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(cleaned)) return false;

  const totp = new OTPAuth.TOTP({
    issuer: "MiaFinance",
    algorithm: "SHA1",
    digits: 6,
    period: 30,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });

  const delta = totp.validate({ token: cleaned, window: 1 });
  return delta !== null;
}

export function generateRecoveryCodes(count = 8): { plain: string[]; hashes: string[] } {
  const plain: string[] = [];
  const hashes: string[] = [];

  for (let i = 0; i < count; i++) {
    const raw = crypto.randomBytes(5).toString("hex").toUpperCase();
    const formatted = `${raw.slice(0, 5)}-${raw.slice(5, 10)}`;
    plain.push(formatted);
    hashes.push(sha256Hex(formatted));
  }

  return { plain, hashes };
}

export function hashRecoveryCode(code: string): string {
  return sha256Hex(code.trim().toUpperCase());
}
