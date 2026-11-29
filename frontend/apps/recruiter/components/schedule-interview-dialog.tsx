"use client";

import { useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus } from "lucide-react";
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
import {
  candidatesService,
  interviewsMutations,
  recruitmentKeys,
  requirementsService,
} from "@/lib/api/services/recruitment.services";
import {
  scheduleInterviewSchema,
  type ScheduleInterviewValues,
} from "@/lib/api/contracts/mutations";
import { isApiError, toUserMessage } from "@/lib/api/errors";

const MODES = [
  { value: "VIDEO", label: "Video" },
  { value: "PHONE", label: "Phone" },
  { value: "ONSITE", label: "Onsite" },
];

/** Schedules an interview against a live candidate + requirement pair. */
export function ScheduleInterviewDialog() {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  // Picker options come from the same endpoints the list screens use, so they
  // are served from cache when the recruiter has already visited those pages.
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

  const form = useForm<ScheduleInterviewValues>({
    // Cast is required because the schema's input type (fields with
    // `.default()` / `.coerce`) is not the same as its output type, while
    // RHF's Resolver generic expects one shape. Typing the form to the
    // *output* keeps every field strongly typed at the point of use.
    resolver: zodResolver(scheduleInterviewSchema) as Resolver<ScheduleInterviewValues>,
    defaultValues: {
      candidateId: "",
      requirementId: "",
      scheduledAtLocal: "",
      durationMinutes: 45,
      mode: "VIDEO",
      interviewersText: "",
      meetingUrl: "",
      round: 1,
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: ScheduleInterviewValues) => interviewsMutations.schedule(values),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["interviews"] });
      void queryClient.invalidateQueries({ queryKey: ["pipeline"] });
      void queryClient.invalidateQueries({ queryKey: ["analytics"] });
      toast.success("Interview scheduled", {
        description: `${created.candidateName} · round ${created.round}`,
      });
      reset();
      setOpen(false);
    },
    onError: (error) => {
      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field in form.getValues()) {
            setError(issue.field as keyof ScheduleInterviewValues, { message: issue.message });
          }
        }
      }
      toast.error("Could not schedule interview", { description: toUserMessage(error) });
    },
  });

  const busy = isSubmitting || mutation.isPending;

  const candidateOptions = (candidates.data ?? []).map((c) => ({
    value: c.id,
    label: `${c.firstName} ${c.lastName}${c.headline ? ` — ${c.headline}` : ""}`,
  }));
  const requirementOptions = (requirements.data ?? []).map((r) => ({
    value: r.id,
    label: `${r.title} — ${r.clientName}`,
  }));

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
          <CalendarPlus aria-hidden="true" />
          Schedule interview
        </Button>
      </DialogTrigger>

      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>Schedule interview</DialogTitle>
          <DialogDescription>Book a slot and notify the panel.</DialogDescription>
        </DialogHeader>

        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="candidateId"
                label="Candidate"
                required
                error={errors.candidateId?.message}
                className="sm:col-span-2"
              >
                <Select
                  id="candidateId"
                  placeholder={candidates.isPending ? "Loading candidates…" : "Select a candidate"}
                  options={candidateOptions}
                  disabled={candidates.isPending}
                  {...register("candidateId")}
                />
              </FormField>

              <FormField
                id="requirementId"
                label="Requirement"
                required
                error={errors.requirementId?.message}
                className="sm:col-span-2"
              >
                <Select
                  id="requirementId"
                  placeholder={
                    requirements.isPending ? "Loading requirements…" : "Select a requirement"
                  }
                  options={requirementOptions}
                  disabled={requirements.isPending}
                  {...register("requirementId")}
                />
              </FormField>

              <FormField
                id="scheduledAtLocal"
                label="Date and time"
                required
                error={errors.scheduledAtLocal?.message}
                hint="Your local time — converted to UTC on save"
              >
                <Input
                  id="scheduledAtLocal"
                  type="datetime-local"
                  invalid={Boolean(errors.scheduledAtLocal)}
                  {...register("scheduledAtLocal")}
                />
              </FormField>

              <FormField
                id="durationMinutes"
                label="Duration (minutes)"
                error={errors.durationMinutes?.message}
              >
                <Input
                  id="durationMinutes"
                  type="number"
                  min={5}
                  max={480}
                  {...register("durationMinutes")}
                />
              </FormField>

              <FormField id="mode" label="Mode" required>
                <Select id="mode" options={MODES} {...register("mode")} />
              </FormField>

              <FormField id="round" label="Round" error={errors.round?.message}>
                <Input id="round" type="number" min={1} {...register("round")} />
              </FormField>

              <FormField
                id="meetingUrl"
                label="Meeting link"
                error={errors.meetingUrl?.message}
                className="sm:col-span-2"
              >
                <Input
                  id="meetingUrl"
                  type="url"
                  placeholder="https://meet.example.com/…"
                  invalid={Boolean(errors.meetingUrl)}
                  {...register("meetingUrl")}
                />
              </FormField>
            </div>

            <FormField id="interviewersText" label="Interviewers" hint="Comma or newline separated">
              <Textarea
                id="interviewersText"
                rows={2}
                placeholder="Jane Doe, Hiring Manager"
                {...register("interviewersText")}
              />
            </FormField>
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Scheduling…">
              Schedule
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}
