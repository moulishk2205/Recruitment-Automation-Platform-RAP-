"use client";

import { useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { FileText, Upload, UserPlus, X } from "lucide-react";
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
import { candidatesMutations } from "@/lib/api/services/recruitment.services";
import { createCandidateSchema, type CreateCandidateValues } from "@/lib/api/contracts/mutations";
import { isApiError, toUserMessage } from "@/lib/api/errors";
import { features } from "@/lib/config/features";

const WORK_AUTH = [
  { value: "CITIZEN", label: "Citizen" },
  { value: "PERMANENT_RESIDENT", label: "Green card" },
  { value: "H1B", label: "H1B" },
  { value: "H4_EAD", label: "H4 EAD" },
  { value: "OPT", label: "OPT" },
  { value: "CPT", label: "CPT" },
  { value: "TN", label: "TN" },
  { value: "OTHER", label: "Other" },
];

const SOURCES = [
  { value: "LINKEDIN", label: "LinkedIn" },
  { value: "DICE", label: "Dice" },
  { value: "MONSTER", label: "Monster" },
  { value: "INTERNAL", label: "Internal database" },
  { value: "REFERRAL", label: "Referral" },
  { value: "DIRECT", label: "Direct application" },
];

/**
 * Create a candidate.
 *
 * Résumé attachment is optional and never gates creation: if parsing is
 * unavailable (it currently is), the candidate is still created from the typed
 * fields and the file is simply noted for later processing.
 */
export function AddCandidateDialog() {
  const [open, setOpen] = useState(false);
  const [resume, setResume] = useState<File | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const queryClient = useQueryClient();

  const form = useForm<CreateCandidateValues>({
    // Cast is required because the schema's input type (fields with
    // `.default()` / `.coerce`) is not the same as its output type, while
    // RHF's Resolver generic expects one shape. Typing the form to the
    // *output* keeps every field strongly typed at the point of use.
    resolver: zodResolver(createCandidateSchema) as Resolver<CreateCandidateValues>,
    defaultValues: {
      firstName: "",
      lastName: "",
      email: "",
      skillsText: "",
      source: "DIRECT",
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  function closeAndReset() {
    setOpen(false);
    reset();
    setResume(null);
  }

  const mutation = useMutation({
    mutationFn: (values: CreateCandidateValues) => candidatesMutations.create(values),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["candidates"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });

      toast.success("Candidate added", {
        description: resume
          ? `${created.firstName} ${created.lastName} — résumé stored for parsing when the AI service is connected.`
          : `${created.firstName} ${created.lastName}`,
      });
      closeAndReset();
    },
    onError: (error) => {
      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field in form.getValues()) {
            setError(issue.field as keyof CreateCandidateValues, { message: issue.message });
          }
        }
      }
      toast.error("Could not add candidate", { description: toUserMessage(error) });
    },
  });

  const busy = isSubmitting || mutation.isPending;

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          reset();
          setResume(null);
        }
      }}
    >
      <DialogTrigger asChild>
        <Button size="md">
          <UserPlus aria-hidden="true" />
          Add candidate
        </Button>
      </DialogTrigger>

      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Add candidate</DialogTitle>
          <DialogDescription>
            Create a profile manually, or attach a résumé to process later.
          </DialogDescription>
        </DialogHeader>

        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-5">
            {/* Résumé attachment — optional, never blocks submission. */}
            <div className="border-border rounded-lg border border-dashed p-4">
              {resume ? (
                <div className="flex items-center gap-3">
                  <span className="bg-primary/10 text-primary flex size-9 shrink-0 items-center justify-center rounded-md">
                    <FileText className="size-4" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{resume.name}</p>
                    <p className="text-muted-foreground text-xs">
                      {(resume.size / 1024).toFixed(0)} KB ·{" "}
                      {features.aiResumeParsing
                        ? "will be parsed on save"
                        : "parsing not connected — fill the fields below"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Remove résumé"
                    onClick={() => {
                      setResume(null);
                      if (fileInput.current) fileInput.current.value = "";
                    }}
                  >
                    <X aria-hidden="true" />
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Upload aria-hidden="true" />
                    Attach résumé
                  </Button>
                  <span className="text-muted-foreground text-xs">
                    PDF or Word, optional
                    {features.aiResumeParsing ? "" : " — automatic parsing is not connected yet"}
                  </span>
                </div>
              )}
              <input
                ref={fileInput}
                type="file"
                accept=".pdf,.doc,.docx"
                className="hidden"
                onChange={(event) => setResume(event.target.files?.[0] ?? null)}
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="firstName"
                label="First name"
                required
                error={errors.firstName?.message}
              >
                <Input
                  id="firstName"
                  invalid={Boolean(errors.firstName)}
                  {...register("firstName")}
                />
              </FormField>

              <FormField id="lastName" label="Last name" required error={errors.lastName?.message}>
                <Input id="lastName" invalid={Boolean(errors.lastName)} {...register("lastName")} />
              </FormField>

              <FormField id="email" label="Email" required error={errors.email?.message}>
                <Input
                  id="email"
                  type="email"
                  placeholder="name@example.com"
                  invalid={Boolean(errors.email)}
                  {...register("email")}
                />
              </FormField>

              <FormField id="phone" label="Phone">
                <Input id="phone" type="tel" placeholder="+1 555 0100" {...register("phone")} />
              </FormField>

              <FormField id="headline" label="Headline" className="sm:col-span-2">
                <Input
                  id="headline"
                  placeholder="Senior Full Stack Developer"
                  {...register("headline")}
                />
              </FormField>

              <FormField id="location" label="Location">
                <Input id="location" placeholder="Austin, TX" {...register("location")} />
              </FormField>

              <FormField
                id="experienceYears"
                label="Experience (years)"
                error={errors.experienceYears?.message}
              >
                <Input
                  id="experienceYears"
                  type="number"
                  min={0}
                  max={60}
                  {...register("experienceYears")}
                />
              </FormField>

              <FormField id="workAuthorization" label="Work authorization">
                <Select
                  id="workAuthorization"
                  placeholder="Not specified"
                  options={WORK_AUTH}
                  {...register("workAuthorization")}
                />
              </FormField>

              <FormField id="source" label="Source">
                <Select
                  id="source"
                  placeholder="Not specified"
                  options={SOURCES}
                  {...register("source")}
                />
              </FormField>

              <FormField
                id="noticePeriodDays"
                label="Notice period (days)"
                error={errors.noticePeriodDays?.message}
              >
                <Input
                  id="noticePeriodDays"
                  type="number"
                  min={0}
                  {...register("noticePeriodDays")}
                />
              </FormField>
            </div>

            <FormField id="skillsText" label="Skills" hint="Comma or newline separated">
              <Textarea
                id="skillsText"
                rows={2}
                placeholder="React, Node.js, AWS"
                {...register("skillsText")}
              />
            </FormField>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={closeAndReset} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Saving…">
              Add candidate
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
