"use client";

import { useEffect } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/shared/form-field";
import {
  isMailConfigured,
  mailSettingsFormSchema,
  type MailSettingsFormValues,
} from "@/lib/api/contracts/email";
import { toUserMessage } from "@/lib/api/errors";
import { emailKeys, mailSettingsService } from "@/lib/api/services/email.services";

/**
 * The address RAP sends candidate email from: the recruiter's own mailbox over
 * SMTP. The password is write-only: the server never returns it, so the field
 * stays empty and "leave blank to keep" applies once one is saved.
 */
export function SenderEmailCard() {
  const queryClient = useQueryClient();
  const settings = useQuery({ queryKey: emailKeys.mailSettings(), queryFn: mailSettingsService.get });
  const hasPassword = settings.data?.hasPassword ?? false;

  const form = useForm<MailSettingsFormValues>({
    resolver: zodResolver(mailSettingsFormSchema(hasPassword)) as Resolver<MailSettingsFormValues>,
    defaultValues: {
      fromName: "",
      fromEmail: "",
      replyTo: "",
      smtpHost: "",
      smtpPort: 465,
      smtpSecure: true,
      smtpUser: "",
      smtpPassword: "",
    },
  });
  const { register, handleSubmit, reset, formState } = form;

  useEffect(() => {
    if (!settings.data) return;
    reset({
      fromName: settings.data.fromName,
      fromEmail: settings.data.fromEmail,
      replyTo: settings.data.replyTo ?? "",
      smtpHost: settings.data.smtpHost,
      smtpPort: settings.data.smtpPort ?? 465,
      smtpSecure: settings.data.smtpSecure,
      smtpUser: settings.data.smtpUser,
      smtpPassword: "",
    });
  }, [settings.data, reset]);

  const save = useMutation({
    mutationFn: (values: MailSettingsFormValues) =>
      mailSettingsService.update({
        fromName: values.fromName,
        fromEmail: values.fromEmail,
        replyTo: values.replyTo || undefined,
        smtpHost: values.smtpHost,
        smtpPort: values.smtpPort,
        smtpSecure: values.smtpSecure,
        smtpUser: values.smtpUser,
        smtpPassword: values.smtpPassword || undefined,
      }),
    onSuccess: (saved) => {
      queryClient.setQueryData(emailKeys.mailSettings(), saved);
      toast.success("Sender email saved", { description: "Send a test email to confirm it works." });
    },
    onError: (error) => toast.error("Could not save sender email", { description: toUserMessage(error) }),
  });

  const test = useMutation({
    mutationFn: mailSettingsService.sendTest,
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: emailKeys.mailSettings() }),
  });

  const configured = isMailConfigured(settings.data);
  const errors = formState.errors;

  return (
    <Card id="sender-email" className="max-w-2xl">
      <CardHeader>
        <CardTitle>Sender email</CardTitle>
        <CardDescription>
          Candidate emails are sent from your own mailbox. For Gmail or Outlook, create an app
          password in your account&apos;s security settings and use it below; your normal password
          will not work.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {settings.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading your sender settings…</p>
        ) : settings.isError ? (
          <p className="text-destructive text-sm">{toUserMessage(settings.error)}</p>
        ) : (
          <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="fromName" label="Name candidates see" required error={errors.fromName?.message}>
                <Input id="fromName" placeholder="Your name" {...register("fromName")} />
              </FormField>
              <FormField id="fromEmail" label="Send from" required error={errors.fromEmail?.message}>
                <Input id="fromEmail" type="email" placeholder="you@yourcompany.com" {...register("fromEmail")} />
              </FormField>
              <FormField
                id="replyTo"
                label="Replies go to"
                hint="Leave empty to receive replies at the send-from address."
                error={errors.replyTo?.message}
              >
                <Input id="replyTo" type="email" {...register("replyTo")} />
              </FormField>
            </div>

            <fieldset className="border-border space-y-4 rounded-md border p-4">
              <legend className="px-1 text-sm font-medium">Mail server (SMTP)</legend>
              <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
                <FormField id="smtpHost" label="SMTP server" required error={errors.smtpHost?.message}
                  hint="Gmail: smtp.gmail.com · Outlook: smtp.office365.com">
                  <Input id="smtpHost" placeholder="smtp.gmail.com" {...register("smtpHost")} />
                </FormField>
                <FormField id="smtpPort" label="Port" required error={errors.smtpPort?.message}>
                  <Input id="smtpPort" type="number" inputMode="numeric" {...register("smtpPort")} />
                </FormField>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4" {...register("smtpSecure")} />
                Use SSL/TLS from the start (port 465). Untick for STARTTLS on port 587.
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField id="smtpUser" label="Username" required error={errors.smtpUser?.message}>
                  <Input id="smtpUser" autoComplete="username" {...register("smtpUser")} />
                </FormField>
                <FormField
                  id="smtpPassword"
                  label="App password"
                  required={!hasPassword}
                  hint={hasPassword ? "Saved. Leave empty to keep it." : "Stored encrypted. Never shown again."}
                  error={errors.smtpPassword?.message}
                >
                  <Input id="smtpPassword" type="password" autoComplete="new-password" {...register("smtpPassword")} />
                </FormField>
              </div>
            </fieldset>

            <div className="flex flex-wrap items-center gap-3">
              <Button type="submit" loading={save.isPending}>
                Save sender email
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={!configured || test.isPending || formState.isDirty}
                loading={test.isPending}
                onClick={() => test.mutate()}
              >
                Send test email
              </Button>
              {formState.isDirty && configured ? (
                <span className="text-muted-foreground text-xs">Save your changes before testing.</span>
              ) : null}
            </div>

            <p className="text-sm" role="status">
              {test.data?.ok ? (
                <span className="text-success">Test email sent to {settings.data?.fromEmail}. Check that inbox.</span>
              ) : test.data && !test.data.ok ? (
                <span className="text-destructive">{test.data.error ?? "The test email failed."}</span>
              ) : test.isError ? (
                <span className="text-destructive">{toUserMessage(test.error)}</span>
              ) : settings.data?.verifiedAt ? (
                <span className="text-muted-foreground">
                  Last verified {new Date(settings.data.verifiedAt).toLocaleString()}.
                </span>
              ) : configured ? (
                <span className="text-muted-foreground">Not verified yet. Send a test email.</span>
              ) : null}
            </p>
          </form>
        )}
      </CardContent>
    </Card>
  );
}
