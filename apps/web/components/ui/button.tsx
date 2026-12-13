import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const variants = cva("button", { variants: { variant: { primary: "button-primary", outline: "button-outline", ghost: "button-ghost" }, size: { normal: "", icon: "button-icon", small: "button-small" } }, defaultVariants: { variant: "outline", size: "normal" } });

type Props = React.ComponentProps<"button"> & VariantProps<typeof variants> & { asChild?: boolean };
export function Button({ className, variant, size, asChild, ...props }: Props) {
  const Target = asChild ? Slot : "button";
  return <Target {...props} className={cn(variants({ variant, size }), className)} />;
}
