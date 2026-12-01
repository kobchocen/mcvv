"use client";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { initialsFromName } from "@/lib/account/avatar";
import { cn } from "@/lib/utils";

export function McvvAccountAvatar({
  name,
  src,
  className,
  initialsClassName,
}: {
  name: string;
  src?: string | null;
  className?: string;
  initialsClassName?: string;
}) {
  return (
    <Avatar className={cn("size-8", className)}>
      {src ? <AvatarImage src={src} alt="" referrerPolicy="no-referrer" /> : null}
      <AvatarFallback
        className={cn("bg-race-accent-solid font-semibold text-white", initialsClassName)}
      >
        {initialsFromName(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export function AccountUnreadDot({ show, className }: { show: boolean; className?: string }) {
  if (!show) {
    return null;
  }
  return (
    <span
      className={cn(
        "absolute right-0 top-0 size-2.5 rounded-full bg-race-accent-solid ring-2 ring-race-forest",
        className,
      )}
      aria-hidden="true"
    />
  );
}
