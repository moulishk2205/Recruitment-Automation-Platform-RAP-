"use client";

import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Send } from "lucide-react";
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
import { FormField } from "@/components/shared/form-field";
import {
  candidatesService,
  recruitmentKeys,
  requirementsService,
  submissionsMutations,
} from "@/lib/api/services/recruitment.services";
import { createSubmissionSchema, type CreateSubmissionValues } from "@/lib/api/contracts/mutations";
import { isApiError, toUserMessage } from "@/lib/api/errors";

const TAX_TERMS = [
  { value: "W2", label: "W2" },
  { value: "C2C", label: "C2C" },
  { value: "TEMP_1099", label: "1099" },
  { value: "FULL_TIME", label: "Full-time" },
  { value: "CONTRACT", label: "Contract" },
];

/** Submits a candidate to a client requirement. */
export function NewSubmissionDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const candidates = useQuery({
    queryKey: recruitmentKeys.candidates(),
    queryFn: () => candidatesService.list(),
    enabled: open,
  });
  const requirements = useQuery({
    queryKey: recruitmentKeys.requirements(),
    queryFn: () => requirementsService.list(),
    enabled: open,
  });

  const form = useForm<CreateSubmissionValues>({
    // Cast is required because the schema's input type (fields with
    // `.default()` / `.coerce`) is not the same as its output type, while
    // RHF's Resolver generic expects one shape. Typing the form to the
    // *output* keeps every field strongly typed at the point of use.
    resolver: zodResolver(createSubmissionSchema) as Resolver<CreateSubmissionValues>,
    defaultValues: { candidateId: "", requirementId: "", currency: "USD", primary: true },
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: CreateSubmissionValues) => submissionsMutations.create(values),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["submissions"] });
      void queryClient.invalidateQueries({ queryKey: ["pipeline"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      toast.success("Submission created", {
        description: `${created.candidateName} → ${created.clientName}`,
      });
      reset();
      setOpen(false);
    },
    onError: (error) => {
      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field in form.getValues()) {
            setError(issue.field as keyof CreateSubmissionValues, { message: issue.message });
          }
        }
      }
      toast.error("Could not create submission", { description: toUserMessage(error) });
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
        <Button size="md">
          <Send aria-hidden="true" />
          New submission
        </Button>
      </DialogTrigger>

      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>New submission</DialogTitle>
          <DialogDescription>Submit a candidate to a client requirement.</DialogDescription>
        </DialogHeader>

        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-4">
            <FormField
              id="candidateId"
              label="Candidate"
              required
              error={errors.candidateId?.message}
            >
              <Select
                id="candidateId"
                placeholder={candidates.isPending ? "Loading…" : "Select a candidate"}
                options={(candidates.data ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.firstName} ${c.lastName}`,
                }))}
                disabled={candidates.isPending}
                {...register("candidateId")}
              />
            </FormField>

            <FormField
              id="requirementId"
              label="Requirement"
              required
              error={errors.requirementId?.message}
            >
              <Select
                id="requirementId"
                placeholder={requirements.isPending ? "Loading…" : "Select a requirement"}
                options={(requirements.data ?? []).map((r) => ({
                  value: r.id,
                  label: `${r.title} — ${r.clientName}`,
                }))}
                disabled={requirements.isPending}
                {...register("requirementId")}
              />
            </FormField>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="submittedRate"
                label="Submitted rate"
                error={errors.submittedRate?.message}
              >
                <Input
                  id="submittedRate"
                  type="number"
                  min={0}
                  placeholder="95"
                  {...register("submittedRate")}
                />
              </FormField>

              <FormField id="currency" label="Currency">
                <Input id="currency" placeholder="USD" {...register("currency")} />
              </FormField>
            </div>

            <FormField id="taxTerm" label="Tax term">
              <Select
                id="taxTerm"
                placeholder="Not specified"
                options={TAX_TERMS}
                {...register("taxTerm")}
              />
            </FormField>

            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-primary size-4 cursor-pointer"
                {...register("primary")}
              />
              Primary submission (uncheck for a backup)
            </label>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Submitting…">
              Create submission
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
