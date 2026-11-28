import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useNavigate } from "react-router";
import { toast } from "sonner";
import { z } from "zod";
import { createCourse } from "@/api/courses";
import { coursePath } from "@/components/layout/navigation";
import { Button } from "@/components/ui/button";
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
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { coursesQuery } from "./queries";

const courseForm = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter a course name.")
    .max(120, "Use at most 120 characters."),
});

export function NewCourseDialog() {
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<z.infer<typeof courseForm>>({
    defaultValues: { name: "" },
    resolver: zodResolver(courseForm),
  });
  const create = useMutation({
    mutationFn: createCourse,
    onSuccess: (course) => {
      queryClient.setQueryData(coursesQuery.queryKey, (courses) => [
        ...(courses ?? []).filter((item) => item.id !== course.id),
        course,
      ]);
      void queryClient.invalidateQueries({
        queryKey: coursesQuery.queryKey,
        exact: true,
      });
      setOpen(false);
      reset();
      toast.success("Course created");
      void navigate(coursePath(course.id));
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (create.isPending) return;
        setOpen(next);
        if (!next) {
          reset();
          create.reset();
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm">
          <Plus data-icon="inline-start" /> New course
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>New course</DialogTitle>
          <DialogDescription>
            Give your course a name to create its workspace.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-5"
          onSubmit={handleSubmit(({ name }) => create.mutate(name))}
        >
          <FieldGroup>
            <Field data-invalid={Boolean(errors.name)}>
              <FieldLabel htmlFor="course-name">Course name</FieldLabel>
              <Input
                id="course-name"
                placeholder="e.g. Signals and Systems"
                maxLength={120}
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? "course-name-error" : undefined}
                disabled={create.isPending}
                {...register("name")}
              />
              <FieldError id="course-name-error" errors={[errors.name]} />
            </Field>
          </FieldGroup>
          {create.error && (
            <p role="alert" className="text-sm text-destructive-foreground">
              {create.error.message}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={create.isPending}
              onClick={() => {
                setOpen(false);
                reset();
                create.reset();
              }}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={create.isPending}>
              {create.isPending && <Spinner data-icon="inline-start" />}
              Create course
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
