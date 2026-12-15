"use client";

import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";

import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogForm,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import { requirementsMutations } from "@/lib/api/services/recruitment.services";
import {
  createRequirementSchema,
  type CreateRequirementValues,
} from "@/lib/api/contracts/mutations";
import { isApiError, toUserMessage } from "@/lib/api/errors";
import { JdAnalysisPanel } from "@/apps/recruiter/components/jd-analysis-panel";

const EMPLOYMENT_TYPES = [
  { value: "FULL_TIME", label: "Full-time" },
  { value: "CONTRACT", label: "Contract" },
  { value: "W2", label: "W2" },
  { value: "C2C", label: "C2C" },
  { value: "TEMP_1099", label: "1099" },
];

const PRIORITIES = [
  { value: "LOW", label: "Low" },
  { value: "MEDIUM", label: "Medium" },
  { value: "HIGH", label: "High" },
  { value: "CRITICAL", label: "Critical" },
];

/**
 * Create a requirement.
 *
 * The JD panel is an AI *enhancement*: it can pre-fill fields when the parsing
 * service exists, but the form is entirely usable without it and never blocks
 * submission on it.
 */
export function NewRequirementDialog({
  triggerVariant = "primary",
}: {
  /** Pages whose main action is elsewhere show the trigger quieter. */
  triggerVariant?: "primary" | "outline";
} = {}) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<CreateRequirementValues>({
    // Cast is required because the schema's input type (fields with
    // `.default()` / `.coerce`) is not the same as its output type, while
    // RHF's Resolver generic expects one shape. Typing the form to the
    // *output* keeps every field strongly typed at the point of use.
    resolver: zodResolver(createRequirementSchema) as Resolver<CreateRequirementValues>,
    defaultValues: {
      title: "",
      clientName: "",
      location: "",
      remote: false,
      employmentType: "FULL_TIME",
      priority: "MEDIUM",
      openings: 1,
      skillsText: "",
      currency: "USD",
      openImmediately: true,
      description: "",
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: CreateRequirementValues) => requirementsMutations.create(values),
    onSuccess: (created) => {
      // Refresh every surface that counts requirements.
      void queryClient.invalidateQueries({ queryKey: ["requirements"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      toast.success("Requirement created", {
        description: `${created.reference} · ${created.title}`,
      });
      reset();
      setOpen(false);
    },
    onError: (error) => {
      // Bind field-level errors from the backend to their inputs.
      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field in form.getValues()) {
            setError(issue.field as keyof CreateRequirementValues, { message: issue.message });
          }
        }
      }
      toast.error("Could not create requirement", { description: toUserMessage(error) });
    },
  });

  const busy = isSubmitting || mutation.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="md" variant={triggerVariant}>
          <Plus aria-hidden="true" />
          New requirement
        </Button>
      </DialogTrigger>

      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>New requirement</DialogTitle>
          <DialogDescription>
            Capture the role, then open it for sourcing straight away.
          </DialogDescription>
        </DialogHeader>

        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-5">
            <JdAnalysisPanel
              onApply={(parsed) => {
                const opts = { shouldValidate: true, shouldDirty: true } as const;
                if (parsed.title) setValue("title", parsed.title, opts);
                if (parsed.location) setValue("location", parsed.location, opts);
                if (parsed.remote !== undefined) setValue("remote", parsed.remote, opts);
                if (parsed.employmentType) setValue("employmentType", parsed.employmentType, opts);
                if (parsed.minExperienceYears !== undefined) {
                  setValue("minExperienceYears", parsed.minExperienceYears, opts);
                }
                if (parsed.rateMin !== undefined) setValue("rateMin", parsed.rateMin, opts);
                if (parsed.rateMax !== undefined) setValue("rateMax", parsed.rateMax, opts);
                if (parsed.currency) setValue("currency", parsed.currency, opts);
                if (parsed.skillsText) setValue("skillsText", parsed.skillsText, opts);
                if (parsed.description) setValue("description", parsed.description, opts);
              }}
            />

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="title" label="Job title" required error={errors.title?.message}>
                <Input
                  id="title"
                  placeholder="Senior React Developer"
                  invalid={Boolean(errors.title)}
                  aria-describedby={errors.title ? "title-error" : undefined}
                  {...register("title")}
                />
              </FormField>

              <FormField id="clientName" label="Client" required error={errors.clientName?.message}>
                <Input
                  id="clientName"
                  placeholder="Acme Corp"
                  invalid={Boolean(errors.clientName)}
                  aria-describedby={errors.clientName ? "clientName-error" : undefined}
                  {...register("clientName")}
                />
              </FormField>

              <FormField id="location" label="Location" required error={errors.location?.message}>
                <Input
                  id="location"
                  placeholder="Bengaluru, India"
                  invalid={Boolean(errors.location)}
                  aria-describedby={errors.location ? "location-error" : undefined}
                  {...register("location")}
                />
              </FormField>

              <FormField id="employmentType" label="Employment type" required>
                <Select
                  id="employmentType"
                  options={EMPLOYMENT_TYPES}
                  {...register("employmentType")}
                />
              </FormField>

              <FormField id="priority" label="Priority">
                <Select id="priority" options={PRIORITIES} {...register("priority")} />
              </FormField>

              <FormField id="openings" label="Openings" required error={errors.openings?.message}>
                <Input
                  id="openings"
                  type="number"
                  min={1}
                  invalid={Boolean(errors.openings)}
                  {...register("openings")}
                />
              </FormField>

              <FormField
                id="minExperienceYears"
                label="Minimum experience (years)"
                error={errors.minExperienceYears?.message}
              >
                <Input
                  id="minExperienceYears"
                  type="number"
                  min={0}
                  {...register("minExperienceYears")}
                />
              </FormField>

              <FormField id="hiringManager" label="Hiring manager">
                <Input id="hiringManager" placeholder="Jane Doe" {...register("hiringManager")} />
              </FormField>

              <FormField id="rateMin" label="Rate min" error={errors.rateMin?.message}>
                <Input
                  id="rateMin"
                  type="number"
                  min={0}
                  placeholder="90"
                  {...register("rateMin")}
                />
              </FormField>

              <FormField id="rateMax" label="Rate max" error={errors.rateMax?.message}>
                <Input
                  id="rateMax"
                  type="number"
                  min={0}
                  placeholder="120"
                  {...register("rateMax")}
                />
              </FormField>

              <FormField id="currency" label="Currency">
                <Input id="currency" placeholder="USD" {...register("currency")} />
              </FormField>

              <FormField id="targetCloseDate" label="Target joining date">
                <Input id="targetCloseDate" type="date" {...register("targetCloseDate")} />
              </FormField>
            </div>

            <FormField
              id="skillsText"
              label="Skills"
              hint="Comma or newline separated — e.g. React, TypeScript, AWS"
            >
              <Textarea id="skillsText" rows={2} {...register("skillsText")} />
            </FormField>

            <FormField id="description" label="Job description / notes">
              <Textarea
                id="description"
                rows={5}
                placeholder="Paste the JD or add context for the sourcing team…"
                {...register("description")}
              />
            </FormField>

            <div className="flex flex-wrap gap-5">
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-primary size-4 cursor-pointer"
                  {...register("remote")}
                />
                Remote role
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="accent-primary size-4 cursor-pointer"
                  {...register("openImmediately")}
                />
                Open immediately (otherwise saved as draft)
              </label>
            </div>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Creating…">
              Create requirement
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
