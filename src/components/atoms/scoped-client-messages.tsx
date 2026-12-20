import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { getMessages } from "next-intl/server";

import { pickClientMessages, type ScopedClientNamespace } from "@/i18n/client-messages";
import { env } from "@/lib/env";

type ScopedClientMessagesProps = Readonly<{
  locale: string;
  namespaces: readonly ScopedClientNamespace[];
  children: ReactNode;
}>;

/**
 * Doplní klientské překlady pro interní / live stránky (admin, pokladna, cíl, mezičasy, …)
 * nad globálním základem z LocaleLayout, aniž by se posílaly na veřejné stránky.
 */
export async function ScopedClientMessages({
  locale,
  namespaces,
  children,
}: ScopedClientMessagesProps) {
  const messages = await getMessages({ locale });
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={pickClientMessages(messages, namespaces)}
      timeZone={env.TIME_ZONE}
    >
      {children}
    </NextIntlClientProvider>
  );
}
