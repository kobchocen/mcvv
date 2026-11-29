/**
 * QR platba (SPD) pro vrácení startovného na protiúčet plátce.
 */
import { spdPaymentPayload, spdPaymentQrSvg, variableSymbol } from "@/lib/entries/spd";
import { czechAccountToIban, formatIban } from "@/lib/payments/czech-iban";

export function refundQrMessage(
  year: number | null | undefined,
  registrationId: number | null | undefined,
): string {
  const number =
    year && registrationId
      ? `${year}/${registrationId}`
      : registrationId
        ? String(registrationId)
        : "";
  return number ? `MCVV vraceni startovneho ${number}` : "MCVV vraceni startovneho";
}

function refundVs(input: {
  year?: number | null;
  registrationId?: number | null;
  vs?: string | null;
}): string {
  if (input.year && input.registrationId) return variableSymbol(input.year, input.registrationId);
  return input.vs?.replace(/\D/g, "") ?? "";
}

export function refundSpdPayload(input: {
  amount: number;
  counterAccount: string | null | undefined;
  year?: number | null;
  registrationId?: number | null;
  vs?: string | null;
}): string | null {
  const iban = czechAccountToIban(input.counterAccount);
  if (!iban || input.amount <= 0) return null;
  const vs = refundVs(input);
  if (!vs) return null;
  return spdPaymentPayload({
    amount: input.amount,
    vs,
    message: refundQrMessage(input.year, input.registrationId),
    iban,
  });
}

export type RefundQrView = {
  iban: string;
  ibanDisplay: string;
  account: string;
  amount: number;
  vs: string;
  message: string;
  payload: string;
  svg: string;
};

export async function buildRefundQr(input: {
  amount: number;
  counterAccount: string | null | undefined;
  year?: number | null;
  registrationId?: number | null;
  vs?: string | null;
}): Promise<RefundQrView | null> {
  const payload = refundSpdPayload(input);
  const iban = czechAccountToIban(input.counterAccount);
  if (!payload || !iban) return null;
  const vs = refundVs(input);
  const message = refundQrMessage(input.year, input.registrationId);
  const svg = await spdPaymentQrSvg({
    amount: input.amount,
    vs,
    message,
    iban,
  });
  return {
    iban,
    ibanDisplay: formatIban(iban),
    account: input.counterAccount!.trim(),
    amount: Math.round(input.amount),
    vs,
    message,
    payload,
    svg,
  };
}
