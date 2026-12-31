import { useEffect, useState } from "react";
import { Input } from "@/components/ui/input";

/**
 * Number field that lets people type. The text may be empty or out of range for a moment ("1" on the way
 * to "1500"); only a value inside min..max is passed on, so the last good result stays on screen. On leaving
 * the field the text returns to a valid number.
 */
export function NumberInput({ id, value, min, max, step, integer = false, onValue, className, describedBy, message }: { id: string; value: number; min: number; max: number; step?: number | undefined; integer?: boolean; onValue: (n: number) => void; className?: string; describedBy?: string | undefined; message?: string }) {
  const [text, setText] = useState(String(value));
  useEffect(() => { setText((t) => (t !== "" && Number(t) === value ? t : String(value))); }, [value]);
  const number = text === "" ? NaN : Number(text);
  const valid = Number.isFinite(number) && number >= min && number <= max && (!integer || Number.isInteger(number));
  const show = (n: number) => n.toLocaleString("en-US");
  return <>
    <Input
      id={id} type="number" inputMode="decimal" step={step} value={text} className={className}
      aria-invalid={!valid} aria-describedby={[describedBy, valid ? "" : `${id}-range`].filter(Boolean).join(" ") || undefined}
      onChange={(e) => { setText(e.target.value); const n = e.target.valueAsNumber; if (Number.isFinite(n) && n >= min && n <= max && (!integer || Number.isInteger(n))) onValue(n); }}
      onBlur={() => {
        if (valid) return;
        const fixed = Number.isFinite(number) ? Math.min(max, Math.max(min, integer ? Math.round(number) : number)) : value;
        setText(String(fixed)); if (fixed !== value) onValue(fixed);
      }}
    />
    {!valid && <p id={`${id}-range`} className="col-span-full mt-1 text-xs font-medium text-destructive">{message ?? `${integer ? "Whole number from" : "From"} ${show(min)} to ${show(max)}. Until then the result keeps the last valid value.`}</p>}
  </>;
}
