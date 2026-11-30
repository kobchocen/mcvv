import type { ReactNode } from "react";

import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AdminField({
  name,
  label,
  type = "text",
  defaultValue,
  required,
  min,
  max,
  step,
  hint,
  children,
}: {
  name: string;
  label: string;
  type?: string;
  defaultValue?: string | number | null;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  hint?: string;
  children?: ReactNode;
}) {
  const hintId = hint ? `${name}-hint` : undefined;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={name}>{label}</Label>
      {children ?? (
        <Input
          id={name}
          name={name}
          type={type}
          required={required}
          min={min}
          max={max}
          step={step}
          defaultValue={type === "file" ? undefined : (defaultValue ?? "")}
          className="h-10 bg-race-surface"
          aria-describedby={hintId}
        />
      )}
      {hint ? (
        <p id={hintId} className="text-xs text-race-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
