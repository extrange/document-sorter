import type { ComponentProps } from "react";
import { buttonStyles, type ButtonSize, type ButtonVariant } from "@/components/ui/buttonStyles";
import { cn } from "@/lib/utils";

interface ButtonProps extends ComponentProps<"button"> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type ?? "button"}
      className={cn(buttonStyles({ variant, size }), className)}
      {...props}
    />
  );
}
