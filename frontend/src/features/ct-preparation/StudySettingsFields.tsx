import { useId } from "react";
import { Controller, useWatch, type UseFormReturn } from "react-hook-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { defaults, modes, type StudySettings } from "./model";

export function StudySettingsFields({
  form,
  disabled,
}: {
  form: UseFormReturn<StudySettings>;
  disabled: boolean;
}) {
  const id = useId();
  const {
    control,
    register,
    formState: { errors },
  } = form;
  const mode = useWatch({ control, name: "mode" }) ?? defaults.mode;
  return (
    <fieldset disabled={disabled} className="flex min-w-0 flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-[10rem_minmax(0,1fr)]">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id + "-minutes"}>Study time (minutes)</Label>
          <Input
            id={id + "-minutes"}
            type="number"
            min={15}
            max={360}
            step={1}
            aria-invalid={Boolean(errors.minutes)}
            aria-describedby={
              errors.minutes ? id + "-minutes-error" : undefined
            }
            {...register("minutes", { valueAsNumber: true })}
          />
          {errors.minutes && (
            <p
              id={id + "-minutes-error"}
              role="alert"
              className="text-xs text-destructive"
            >
              {errors.minutes.message}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={id + "-mode"}>Study mode</Label>
          <Controller
            control={control}
            name="mode"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={disabled}
              >
                <SelectTrigger
                  id={id + "-mode"}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  className="w-full"
                  aria-describedby={id + "-mode-help"}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Object.entries(modes).map(([value, { label }]) => (
                    <SelectItem key={value} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          />
          <p id={id + "-mode-help"} className="text-xs text-muted-foreground">
            {modes[mode].detail}
          </p>
        </div>
      </div>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer rounded-sm text-muted-foreground hover:text-foreground">
          Advanced settings
        </summary>
        <div className="mt-2 flex flex-col gap-1.5">
          <Label htmlFor={id + "-retrieval"}>Retrieval strategy</Label>
          <Controller
            control={control}
            name="retrieval"
            render={({ field }) => (
              <Select
                value={field.value}
                onValueChange={field.onChange}
                disabled={disabled}
              >
                <SelectTrigger
                  id={id + "-retrieval"}
                  ref={field.ref}
                  onBlur={field.onBlur}
                  className="w-full sm:w-64"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="bm25">BM25 lexical matching</SelectItem>
                  <SelectItem value="hybrid">
                    Hybrid (BM25 + character n-grams)
                  </SelectItem>
                </SelectContent>
              </Select>
            )}
          />
        </div>
      </details>
    </fieldset>
  );
}
