import { useState } from "react";
import { FileText } from "lucide-react";
import type { SlideAnalysis } from "@/api/types";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { MathText } from "@/components/shared/MathText";
import { depths } from "./model";

function ClassificationDetails({ slide }: { slide: SlideAnalysis }) {
  return (
    <>
      <div className="wrap-anywhere">
        {slide.reason_tags.map((tag) => tag.replaceAll("_", " ")).join(", ") ||
          "No reason provided"}
      </div>
      <div className="text-xs text-muted-foreground tabular-nums">
        Recommended {slide.recommended_minutes} min · Density{" "}
        {slide.density_score.toFixed(2)} · Syllabus{" "}
        {slide.syllabus_score.toFixed(2)}
      </div>
    </>
  );
}

export function SlideDepthMatrix({
  slides,
  onSource,
}: {
  slides: SlideAnalysis[];
  onSource?: (slide: number) => void;
}) {
  const [filter, setFilter] = useState("all");
  const filtered =
    filter === "all"
      ? slides
      : slides.filter((slide) => slide.depth_tier === filter);
  return (
    <section className="min-w-0 space-y-3" aria-label="Slide classifications">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Label htmlFor="depth-filter">Study depth</Label>
          <Select value={filter} onValueChange={setFilter}>
            <SelectTrigger id="depth-filter" className="w-35">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All depths</SelectItem>
              {Object.entries(depths).map(([value, label]) => (
                <SelectItem key={value} value={value}>
                  {label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p
          className="text-xs text-muted-foreground tabular-nums"
          aria-live="polite"
        >
          {filtered.length} of {slides.length} slides
        </p>
      </div>
      <div className="rounded-md border">
        <Table aria-label="Slide depth matrix">
          <TableHeader>
            <TableRow>
              <TableHead scope="col" className="w-12 pl-3">
                Slide
              </TableHead>
              <TableHead scope="col">Title</TableHead>
              <TableHead scope="col">Depth</TableHead>
              <TableHead scope="col">Time</TableHead>
              <TableHead scope="col" className="hidden sm:table-cell">
                Classification details
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.map((slide) => (
              <TableRow key={slide.slide_no}>
                <TableCell className="pl-3 tabular-nums">
                  {slide.slide_no}
                </TableCell>
                <TableCell className="min-w-24 wrap-anywhere whitespace-normal sm:min-w-33">
                  {onSource ? (
                    <Button
                      variant="link"
                      className="h-auto px-0 text-left wrap-anywhere whitespace-normal"
                      onClick={() => onSource(slide.slide_no)}
                      aria-label={`Inspect slide ${slide.slide_no}: ${slide.title}`}
                    >
                      <FileText className="shrink-0" data-icon="inline-start" />{" "}
                      {slide.title || `Slide ${slide.slide_no}`}
                    </Button>
                  ) : (
                    <MathText text={slide.title || `Slide ${slide.slide_no}`} />
                  )}
                  <details className="mt-0.5 text-xs text-muted-foreground sm:hidden">
                    <summary className="w-fit cursor-pointer">
                      Why this depth?
                    </summary>
                    <div className="mt-1 space-y-0.5">
                      <ClassificationDetails slide={slide} />
                    </div>
                  </details>
                </TableCell>
                <TableCell>
                  <Badge
                    variant={
                      slide.depth_tier === "deep_dive" ? "secondary" : "outline"
                    }
                    className={
                      slide.depth_tier === "skip"
                        ? "text-muted-foreground"
                        : undefined
                    }
                  >
                    {depths[slide.depth_tier]}
                  </Badge>
                </TableCell>
                <TableCell className="tabular-nums">
                  {slide.allocated_minutes} min
                  {slide.deferred && (
                    <div className="text-xs text-muted-foreground">
                      Deferred
                    </div>
                  )}
                </TableCell>
                <TableCell className="hidden min-w-46 pr-3 whitespace-normal sm:table-cell">
                  <ClassificationDetails slide={slide} />
                </TableCell>
              </TableRow>
            ))}
            {filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="p-4 text-muted-foreground">
                  No slides match this depth.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </section>
  );
}
