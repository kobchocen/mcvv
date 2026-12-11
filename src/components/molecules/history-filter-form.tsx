"use client";

import type { ComponentProps } from "react";

/**
 * GET form of the historical results filters. On submit it leaves out fields that still have
 * their default value (`data-default`), so the shared URL carries only what was changed.
 * Without JavaScript the form still works and simply sends every field.
 */
export function HistoryFilterForm(props: ComponentProps<"form">) {
  return (
    <form
      {...props}
      onSubmit={(event) => {
        props.onSubmit?.(event);
        const skipped: HTMLInputElement[] = [];
        for (const element of Array.from(event.currentTarget.elements)) {
          const field = element as HTMLInputElement;
          const fallback = field.dataset?.default;
          if (field.name && fallback !== undefined && field.value.trim() === fallback) {
            field.disabled = true;
            skipped.push(field);
          }
        }
        // The browser builds the form data right after this handler returns.
        window.setTimeout(() => {
          for (const field of skipped) field.disabled = false;
        }, 0);
      }}
    />
  );
}
