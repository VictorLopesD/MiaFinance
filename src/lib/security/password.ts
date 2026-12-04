import crypto from "crypto";
import { z } from "zod";

export const strongPasswordSchema = z
  .string()
  .min(10, "A senha deve ter no mínimo 10 caracteres.")
  .max(128, "Senha longa demais.")
  .regex(/[A-Z]/, "Inclua pelo menos uma letra maiúscula.")
  .regex(/[a-z]/, "Inclua pelo menos uma letra minúscula.")
  .regex(/[0-9]/, "Inclua pelo menos um número.")
  .regex(/[^A-Za-z0-9]/, "Inclua pelo menos um símbolo (ex: !@#$%).");

type Argon2Fn = (
  algorithm: "argon2id",
  parameters: {
    message: Buffer | string;
    nonce: Buffer;
    parallelism: number;
    tagLength: number;
    memory: number;
    passes: number;
  },
  callback: (err: Error | null, derivedKey: Buffer) => void
) => void;

function getNativeArgon2(): Argon2Fn | null {
  const candidate = (crypto as unknown as { argon2?: Argon2Fn }).argon2;
  return typeof candidate === "function" ? candidate : null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const argon2 = getNativeArgon2();

  if (argon2) {
    const memory = 65536; // 64 MiB
    const passes = 3;
    const parallelism = 1;
    const tagLength = 32;

    const derived = await new Promise<Buffer>((resolve, reject) => {
      argon2(
        "argon2id",
        {
          message: password,
          nonce: salt,
          memory,
          passes,
          parallelism,
          tagLength,
        },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });

    return `argon2id$m=${memory},t=${passes},p=${parallelism}$${salt.toString("base64")}$${derived.toString("base64")}`;
  }

  // Fallback seguro (scrypt N=32768) se ambiente nao tiver Node 24+ argon2
  const derived = await new Promise<Buffer>((resolve, reject) => {
    crypto.scrypt(
      password,
      salt,
      32,
      { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
      (err, key) => {
        if (err) reject(err);
        else resolve(key);
      }
    );
  });
  return `scrypt$N=32768,r=8,p=1$${salt.toString("base64")}$${derived.toString("base64")}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  const parts = storedHash.split("$");
  if (parts.length !== 4) return false;
  const [algo, paramsStr, saltB64, expectedB64] = parts;
  const salt = Buffer.from(saltB64, "base64");
  const expected = Buffer.from(expectedB64, "base64");

  if (algo === "argon2id") {
    const argon2 = getNativeArgon2();
    if (!argon2) return false;

    const params = Object.fromEntries(
      paramsStr.split(",").map((kv) => {
        const [k, v] = kv.split("=");
        return [k, Number(v)];
      })
    );

    const derived = await new Promise<Buffer>((resolve, reject) => {
      argon2(
        "argon2id",
        {
          message: password,
          nonce: salt,
          memory: params.m || 65536,
          passes: params.t || 3,
          parallelism: params.p || 1,
          tagLength: expected.length,
        },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });

    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  if (algo === "scrypt") {
    const derived = await new Promise<Buffer>((resolve, reject) => {
      crypto.scrypt(
        password,
        salt,
        expected.length,
        { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 },
        (err, key) => {
          if (err) reject(err);
          else resolve(key);
        }
      );
    });
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  return false;
}
