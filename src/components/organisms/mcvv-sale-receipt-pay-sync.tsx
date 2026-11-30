"use client";

import type { ReactNode } from "react";

/**
 * A17: z pole účtenky (#receipt-email a jazyk) zkopíruje hodnoty do skrytých polí
 * platebních formulářů těsně před odesláním, takže „Zaplaceno …“ vidí dopsaný e-mail.
 */
export function McvvSaleReceiptPaySync({ children }: { children: ReactNode }) {
  function sync(root: HTMLElement) {
    const email = root.querySelector<HTMLInputElement>("#receipt-email")?.value ?? "";
    const locale = root.querySelector<HTMLSelectElement>("[data-receipt-locale]")?.value ?? "";
    for (const input of root.querySelectorAll<HTMLInputElement>("input[data-receipt-sync]")) {
      input.value = input.dataset.receiptSync === "locale" ? locale : email;
    }
  }

  return (
    <div
      onInput={(e) => sync(e.currentTarget)}
      onChange={(e) => sync(e.currentTarget)}
      onSubmitCapture={(e) => sync(e.currentTarget)}
    >
      {children}
    </div>
  );
}
