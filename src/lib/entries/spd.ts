import QRCode from "qrcode";

export const BANK_ACCOUNT = "2700938285/2010";
export const BANK_IBAN = "CZ8820100000002700938285";
export const BANK_BIC = "FIOBCZPPXXX";

export function variableSymbol(year: number, id: number): string {
  return `${year}${id}`;
}

/** Max. délka zprávy pro příjemce v SPD (QR Platba). */
export const SPD_MSG_MAX = 60;

/** Zpráva pro SPD: bez diakritiky, jen tisknutelné ASCII, bez „*“, max. 60 znaků. */
export function spdSanitizeMessage(message: string): string {
  return message
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\x20-\x7E]/g, " ")
    .replaceAll("*", " ")
    .replaceAll(/\s+/g, " ")
    .trim()
    .slice(0, SPD_MSG_MAX);
}

/** Obecná QR platba (SPD 1.0): celé Kč, VS a zpráva pro příjemce. Výchozí účet je účet závodu. */
export function spdPaymentPayload(input: {
  amount: number;
  vs: string;
  message: string;
  iban?: string;
}): string {
  const am = `${Math.round(input.amount)}.00`;
  const acc = (input.iban ?? BANK_IBAN).replaceAll(/\s+/g, "").toUpperCase();
  const vs = input.vs.replace(/\D/g, "").slice(0, 10);
  const message = spdSanitizeMessage(input.message);
  return `SPD*1.0*ACC:${acc}*AM:${am}*CC:CZK*MSG:${message}*X-VS:${vs}`;
}

export function spdPayload(year: number, id: number, amount: number): string {
  return spdPaymentPayload({
    amount,
    vs: variableSymbol(year, id),
    message: `STARTOVNE MCVV PRIHLASKA ${id}`,
  });
}

export async function spdPaymentQrSvg(input: {
  amount: number;
  vs: string;
  message: string;
  iban?: string;
}): Promise<string> {
  return QRCode.toString(spdPaymentPayload(input), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });
}

export async function spdQrSvg(year: number, id: number, amount: number): Promise<string> {
  return QRCode.toString(spdPayload(year, id, amount), {
    type: "svg",
    margin: 1,
    errorCorrectionLevel: "M",
  });
}
