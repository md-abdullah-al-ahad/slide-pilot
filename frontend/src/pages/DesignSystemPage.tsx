import { useState } from "react";
import { format } from "date-fns";
import katex from "katex";
import {
  CalendarDays,
  CircleHelp,
  FileText,
  Search,
  SlidersHorizontal,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts";
import { toast } from "sonner";
import {
  RequestError,
  WorkspaceState,
} from "@/components/shared/WorkspaceState";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@/components/ui/chart";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import "katex/dist/katex.min.css";

const formula = katex.renderToString(String.raw`f_s \geq 2f_{\max}`, {
  trust: false,
});
const tokens = [
  ["Background", "bg-background text-foreground"],
  ["Workspace", "bg-container text-foreground"],
  ["Sidebar", "bg-sidebar text-sidebar-foreground"],
  ["Popover", "bg-popover text-popover-foreground"],
  ["Primary", "bg-primary text-primary-foreground"],
  ["Muted", "bg-muted text-muted-foreground"],
  ["Accent", "bg-accent text-accent-foreground"],
  ["Border", "bg-border text-foreground"],
] as const;

const sampleRows = [
  { name: "Sampling and reconstruction", source: "Lecture", status: "Ready" },
  { name: "Signals and Systems syllabus", source: "Syllabus", status: "Ready" },
  { name: "Spring practice paper", source: "Past paper", status: "Queued" },
  {
    name: "Frequency response notes",
    source: "Supporting material",
    status: "Needs OCR",
  },
] as const;

const minutes = [
  { topic: "Sampling", allocated: 35 },
  { topic: "Transforms", allocated: 25 },
  { topic: "Revision", allocated: 15 },
];
const chartConfig = {
  allocated: { label: "Study minutes", color: "var(--chart-2)" },
} satisfies ChartConfig;

function Foundations() {
  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-2" aria-label="Typography">
        <h2 className="text-base font-semibold">Typography</h2>
        <p className="text-xl font-semibold tracking-tight">Course heading</p>
        <p className="text-base font-medium">Section heading</p>
        <p className="text-sm">Body text for explanations and controls.</p>
        <p className="text-xs text-muted-foreground">
          Metadata for source pages, dates, and duration.
        </p>
        <div
          aria-label="Sample equation"
          className="mt-1"
          dangerouslySetInnerHTML={{ __html: formula }}
        />
      </section>
      <Separator />
      <section className="flex flex-col gap-3" aria-labelledby="tokens-heading">
        <h2 id="tokens-heading" className="text-base font-semibold">
          Semantic colors
        </h2>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {tokens.map(([label, className]) => (
            <div
              key={label}
              className={
                className + " rounded-md border px-3 py-2 text-xs font-medium"
              }
            >
              {label}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Controls() {
  const [date, setDate] = useState<Date>();
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [commandOpen, setCommandOpen] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      <section
        className="flex flex-wrap items-center gap-2"
        aria-label="Buttons"
      >
        <Button size="sm" onClick={() => toast.success("Example saved")}>
          Save
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => toast.info("Nothing was changed")}
        >
          Preview
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setCommandOpen(true)}>
          Find a source
        </Button>
        <Button
          variant="destructive"
          size="sm"
          onClick={() => toast.warning("This is a sample action.")}
        >
          Remove
        </Button>
        <Button variant="secondary" size="sm" disabled>
          Unavailable
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              aria-label="About this showcase"
              variant="ghost"
              size="icon-sm"
            >
              <CircleHelp />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Examples use synthetic data.</TooltipContent>
        </Tooltip>
      </section>
      <Separator />
      <form
        className="flex max-w-sm flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          setInvalid(!name.trim());
          if (name.trim()) toast.success("Form validated");
        }}
      >
        <h2 className="text-base font-semibold">Form controls</h2>
        <FieldGroup className="gap-4">
          <Field data-invalid={invalid}>
            <FieldLabel htmlFor="showcase-name">Study session</FieldLabel>
            <Input
              id="showcase-name"
              value={name}
              aria-invalid={invalid}
              aria-describedby={invalid ? "showcase-name-error" : undefined}
              onChange={(event) => {
                setName(event.target.value);
                setInvalid(false);
              }}
              placeholder="e.g. Sampling review"
            />
            {invalid && (
              <FieldError id="showcase-name-error">
                Enter a study session name.
              </FieldError>
            )}
          </Field>
          <Field>
            <FieldLabel htmlFor="showcase-depth">Study depth</FieldLabel>
            <Select defaultValue="core">
              <SelectTrigger id="showcase-depth">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value="skim">Skim</SelectItem>
                  <SelectItem value="core">Core</SelectItem>
                  <SelectItem value="deep">Deep Dive</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel htmlFor="showcase-date">Target date</FieldLabel>
            <Popover>
              <PopoverTrigger asChild>
                <Button
                  id="showcase-date"
                  variant="outline"
                  className="justify-start"
                >
                  <CalendarDays data-icon="inline-start" />{" "}
                  {date ? format(date, "PPP") : "Choose a date"}
                </Button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-auto p-0">
                <Calendar mode="single" selected={date} onSelect={setDate} />
              </PopoverContent>
            </Popover>
          </Field>
          <Field orientation="horizontal">
            <Checkbox id="showcase-reviewed" />
            <FieldLabel htmlFor="showcase-reviewed">
              Include in revision
            </FieldLabel>
          </Field>
        </FieldGroup>
        <Button size="sm" type="submit" className="self-start">
          Validate form
        </Button>
      </form>
      <Separator />
      <section className="flex flex-wrap gap-2" aria-label="Overlays">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" size="sm">
              <SlidersHorizontal data-icon="inline-start" /> Actions
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <DropdownMenuGroup>
              <DropdownMenuItem
                onSelect={() => toast.success("Export selected")}
              >
                Export
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setCommandOpen(true)}>
                Find source
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <Dialog>
          <DialogTrigger asChild>
            <Button variant="outline" size="sm">
              Open dialog
            </Button>
          </DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Practice session</DialogTitle>
              <DialogDescription>
                Prepare a session for lecture review and question practice.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button
                size="sm"
                onClick={() => toast.success("Session previewed")}
              >
                Preview session
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Sheet>
          <SheetTrigger asChild>
            <Button variant="outline" size="sm">
              Open sheet
            </Button>
          </SheetTrigger>
          <SheetContent>
            <SheetHeader>
              <SheetTitle>Source details</SheetTitle>
              <SheetDescription>
                Inspect documents and their physical page references.
              </SheetDescription>
            </SheetHeader>
            <SheetFooter>
              <SheetClose asChild>
                <Button variant="outline" size="sm">
                  Close
                </Button>
              </SheetClose>
            </SheetFooter>
          </SheetContent>
        </Sheet>
        <Dialog open={commandOpen} onOpenChange={setCommandOpen}>
          <DialogContent className="gap-0 p-0">
            <DialogHeader className="sr-only">
              <DialogTitle>Find a source</DialogTitle>
              <DialogDescription>
                Search the example course sources.
              </DialogDescription>
            </DialogHeader>
            <Command>
              <CommandInput placeholder="Search sources…" />
              <CommandList>
                <CommandEmpty>No matching source.</CommandEmpty>
                <CommandGroup heading="Course sources">
                  {sampleRows.map(({ name }) => (
                    <CommandItem
                      key={name}
                      onSelect={() => {
                        setCommandOpen(false);
                        toast.info(name);
                      }}
                    >
                      <FileText /> {name}
                    </CommandItem>
                  ))}
                </CommandGroup>
              </CommandList>
            </Command>
          </DialogContent>
        </Dialog>
      </section>
    </div>
  );
}

function DataAndStates() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [showError, setShowError] = useState(true);
  const visible = sampleRows.filter(
    (row) =>
      (status === "all" || row.status === status) &&
      row.name.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="flex flex-col gap-5">
      <section className="flex flex-col gap-3" aria-labelledby="source-heading">
        <h2 id="source-heading" className="text-base font-semibold">
          Documents
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            aria-label="Search example documents"
            type="search"
            placeholder="Search documents…"
            className="h-8 w-52"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="Filter by status" size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                <SelectItem value="all">All statuses</SelectItem>
                <SelectItem value="Ready">Ready</SelectItem>
                <SelectItem value="Queued">Queued</SelectItem>
                <SelectItem value="Needs OCR">Needs OCR</SelectItem>
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        <ScrollArea className="rounded-md border">
          <Table aria-label="Synthetic course documents">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {visible.map((row) => (
                <TableRow key={row.name}>
                  <TableCell className="wrap-anywhere whitespace-normal">
                    {row.name}
                  </TableCell>
                  <TableCell className="whitespace-normal">
                    {row.source}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant="outline"
                      className={
                        row.status === "Ready"
                          ? "text-status-positive"
                          : row.status === "Needs OCR"
                            ? "text-status-warning"
                            : "text-muted-foreground"
                      }
                    >
                      {row.status}
                    </Badge>
                  </TableCell>
                </TableRow>
              ))}
              {!visible.length && (
                <TableRow>
                  <TableCell colSpan={3}>
                    No documents match your filters.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </ScrollArea>
      </section>
      <Separator />
      <section
        className="flex flex-col gap-3"
        aria-labelledby="progress-heading"
      >
        <h2 id="progress-heading" className="text-base font-semibold">
          Progress and feedback
        </h2>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <span>Roadmap completion</span>
          <span className="tabular-nums">45%</span>
        </div>
        <Progress aria-label="Roadmap completion" value={45} />
        <div
          role="status"
          aria-label="Loading row example"
          className="flex items-center gap-3"
        >
          <Skeleton className="size-5" />
          <Skeleton className="h-4 w-44" />
        </div>
        {showError ? (
          <RequestError
            message="This example simulates a failed document request."
            retry={() => setShowError(false)}
          />
        ) : (
          <WorkspaceState
            icon={Search}
            title="No results"
            description="Adjust your filters to find more sources."
          />
        )}
      </section>
      <Separator />
      <section
        aria-labelledby="chart-heading"
        className="flex min-w-0 flex-col gap-3"
      >
        <h2 id="chart-heading" className="text-base font-semibold">
          Allocated study minutes
        </h2>
        <ChartContainer config={chartConfig} className="h-52 w-full min-w-0">
          <BarChart
            accessibilityLayer
            data={minutes}
            margin={{ top: 8, right: 12, bottom: 4 }}
          >
            <CartesianGrid vertical={false} />
            <XAxis dataKey="topic" tickLine={false} axisLine={false} />
            <YAxis
              width={32}
              tickLine={false}
              axisLine={false}
              allowDecimals={false}
            />
            <ChartTooltip content={<ChartTooltipContent />} />
            <Bar
              dataKey="allocated"
              fill="var(--color-allocated)"
              radius={3}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </section>
    </div>
  );
}

export default function DesignSystemPage() {
  return (
    <section
      aria-labelledby="design-heading"
      className="flex max-w-5xl flex-col gap-4 px-4 py-5 sm:px-6"
    >
      <header className="flex items-center justify-between gap-3">
        <h1
          id="design-heading"
          className="text-xl font-semibold tracking-tight"
        >
          Design system
        </h1>
        <ThemeToggle />
      </header>
      <Tabs defaultValue="foundations" className="min-w-0 gap-4">
        <TabsList>
          <TabsTrigger value="foundations">Foundations</TabsTrigger>
          <TabsTrigger value="controls">Controls</TabsTrigger>
          <TabsTrigger value="data">Data &amp; states</TabsTrigger>
        </TabsList>
        <TabsContent value="foundations">
          <Foundations />
        </TabsContent>
        <TabsContent value="controls">
          <Controls />
        </TabsContent>
        <TabsContent value="data">
          <DataAndStates />
        </TabsContent>
      </Tabs>
    </section>
  );
}
