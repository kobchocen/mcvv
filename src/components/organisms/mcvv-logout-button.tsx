"use client";

import { useFormStatus } from "react-dom";
import { LogOut } from "lucide-react";

import { logoutHome } from "@/lib/auth/actions";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

function LogoutSubmit({
  label,
  pendingLabel,
  className,
  variant,
}: {
  label: string;
  pendingLabel: string;
  className?: string;
  variant: "icon" | "row";
}) {
  const { pending } = useFormStatus();
  const text = pending ? pendingLabel : label;
  if (variant === "row") {
    return (
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "flex w-full items-center gap-2.5 rounded-[10px] px-2.5 py-2 text-left text-sm font-medium text-foreground/85 transition-colors hover:bg-race-forest-2 hover:text-foreground disabled:opacity-60 dark:text-white/80 dark:hover:bg-white/8 dark:hover:text-white",
          className,
        )}
        aria-label={text}
      >
        {pending ? (
          <Spinner className="size-4 shrink-0" />
        ) : (
          <LogOut className="size-4 shrink-0" aria-hidden="true" />
        )}
        <span>{text}</span>
      </button>
    );
  }
  return (
    <Button
      type="submit"
      variant="ghost"
      size="icon"
      disabled={pending}
      className={className}
      aria-label={text}
      title={text}
    >
      {pending ? (
        <Spinner className="size-[18px]" />
      ) : (
        <LogOut className="size-[18px]" aria-hidden="true" />
      )}
      <span className="sr-only">{text}</span>
    </Button>
  );
}

export function McvvLogoutButton({
  label,
  pendingLabel,
  className,
  variant = "icon",
}: {
  label: string;
  pendingLabel: string;
  className?: string;
  variant?: "icon" | "row";
}) {
  return (
    <form action={logoutHome}>
      <LogoutSubmit
        label={label}
        pendingLabel={pendingLabel}
        className={cn(className)}
        variant={variant}
      />
    </form>
  );
}
