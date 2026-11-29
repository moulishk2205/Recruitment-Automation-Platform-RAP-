"use client";

import { useMemo, useRef, useState } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { FormField } from "@/components/shared/form-field";
import {
  emailTemplateFormSchema,
  renderTemplatePreview,
  unknownPlaceholders,
  type EmailTemplate,
  type EmailTemplateFormValues,
} from "@/lib/api/contracts/email";
import { toUserMessage } from "@/lib/api/errors";
import { emailKeys, emailTemplatesService, mailSettingsService } from "@/lib/api/services/email.services";
import { templatePreviewValues } from "@/lib/utils/template-values";

const EMPTY: EmailTemplateFormValues = { name: "", subject: "", body: "" };

/**
 * Outreach templates. Placeholders such as {{candidate.firstName}} are filled
 * in per recipient when sending. The list starts empty on purpose: RAP ships
 * no canned outreach copy.
 */
export function EmailTemplatesCard() {
  const queryClient = useQueryClient();
  const templates = useQuery({ queryKey: emailKeys.templates(), queryFn: emailTemplatesService.list });
  const variables = useQuery({ queryKey: emailKeys.variables(), queryFn: emailTemplatesService.variables });
  const sender = useQuery({ queryKey: emailKeys.mailSettings(), queryFn: mailSettingsService.get });
  const [editing, setEditing] = useState<EmailTemplate | "new" | null>(null);

  const remove = useMutation({
    mutationFn: (id: string) => emailTemplatesService.remove(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: emailKeys.templates() });
      toast.success("Template deleted");
    },
    onError: (error) => toast.error("Could not delete template", { description: toUserMessage(error) }),
  });

  return (
    <Card className="max-w-3xl">
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div>
          <CardTitle>Email templates</CardTitle>
          <CardDescription>
            Write the message once; RAP fills in each candidate&apos;s name, the role and your
            details when you send.
          </CardDescription>
        </div>
        {editing === null ? (
          <Button size="sm" onClick={() => setEditing("new")}>
            New template
          </Button>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-4">
        {editing !== null ? (
          <TemplateEditor
            key={editing === "new" ? "new" : editing.id}
            template={editing === "new" ? null : editing}
            knownKeys={new Set((variables.data ?? []).map((v) => v.key))}
            variables={variables.data ?? []}
            previewValues={templatePreviewValues({ sender: sender.data })}
            onDone={() => setEditing(null)}
          />
        ) : null}

        {templates.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading templates…</p>
        ) : templates.isError ? (
          <p className="text-destructive text-sm">{toUserMessage(templates.error)}</p>
        ) : (templates.data ?? []).length === 0 ? (
          editing === null ? (
            <p className="text-muted-foreground border-border rounded-md border border-dashed p-4 text-sm">
              No outreach template yet. Add the message you want candidates to receive, then select
              candidates in a requirement and choose <strong>Email candidates</strong>.
            </p>
          ) : null
        ) : (
          <ul className="divide-border border-border divide-y rounded-md border">
            {(templates.data ?? []).map((template) => (
              <li key={template.id} className="flex items-center justify-between gap-4 p-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{template.name}</p>
                  <p className="text-muted-foreground truncate text-xs">{template.subject}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button size="sm" variant="outline" onClick={() => setEditing(template)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={remove.isPending && remove.variables === template.id}
                    onClick={() => {
                      if (window.confirm(`Delete the template "${template.name}"?`)) remove.mutate(template.id);
                    }}
                  >
                    Delete
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function TemplateEditor({
  template,
  knownKeys,
  variables,
  previewValues,
  onDone,
}: {
  template: EmailTemplate | null;
  knownKeys: ReadonlySet<string>;
  variables: readonly { key: string; description: string }[];
  previewValues: Record<string, string> | null;
  onDone: () => void;
}) {
  const queryClient = useQueryClient();
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const form = useForm<EmailTemplateFormValues>({
    resolver: zodResolver(emailTemplateFormSchema) as Resolver<EmailTemplateFormValues>,
    defaultValues: template ? { name: template.name, subject: template.subject, body: template.body } : EMPTY,
  });
  const { register, handleSubmit, watch, setValue, formState } = form;
  const subject = watch("subject");
  const body = watch("body");

  const unknown = useMemo(
    () => (knownKeys.size === 0 ? [] : unknownPlaceholders(`${subject}\n${body}`, knownKeys)),
    [subject, body, knownKeys],
  );

  const save = useMutation({
    mutationFn: (values: EmailTemplateFormValues) =>
      template ? emailTemplatesService.update(template.id, values) : emailTemplatesService.create(values),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: emailKeys.templates() });
      toast.success(template ? "Template updated" : "Template saved");
      onDone();
    },
    onError: (error) => toast.error("Could not save template", { description: toUserMessage(error) }),
  });

  const insert = (key: string) => {
    const token = `{{${key}}}`;
    const el = bodyRef.current;
    const current = form.getValues("body");
    const start = el?.selectionStart ?? current.length;
    const end = el?.selectionEnd ?? current.length;
    setValue("body", current.slice(0, start) + token + current.slice(end), { shouldDirty: true, shouldValidate: true });
    requestAnimationFrame(() => {
      el?.focus();
      el?.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const bodyField = register("body");

  return (
    <form
      onSubmit={handleSubmit((values) => save.mutate(values))}
      noValidate
      className="border-border space-y-4 rounded-md border p-4"
    >
      <FormField id="tplName" label="Template name" required error={formState.errors.name?.message}>
        <Input id="tplName" placeholder="First contact" {...register("name")} />
      </FormField>
      <FormField id="tplSubject" label="Subject" required error={formState.errors.subject?.message}>
        <Input id="tplSubject" {...register("subject")} />
      </FormField>
      <FormField id="tplBody" label="Message" required error={formState.errors.body?.message}>
        <Textarea
          id="tplBody"
          rows={10}
          {...bodyField}
          ref={(el) => {
            bodyField.ref(el);
            bodyRef.current = el;
          }}
        />
      </FormField>

      {variables.length > 0 ? (
        <div className="space-y-1.5">
          <p className="text-muted-foreground text-xs">Insert a placeholder at the cursor:</p>
          <div className="flex flex-wrap gap-1.5">
            {variables.map((variable) => (
              <button
                key={variable.key}
                type="button"
                title={variable.description}
                onClick={() => insert(variable.key)}
                className="border-border hover:bg-muted focus-visible:outline-ring rounded border px-2 py-0.5 font-mono text-xs focus-visible:outline-2"
              >
                {variable.key}
              </button>
            ))}
          </div>
          <p className="text-muted-foreground text-xs">
            Add a fallback for missing values: <code>{"{{candidate.firstName|there}}"}</code>
          </p>
        </div>
      ) : null}

      {unknown.length > 0 ? (
        <p role="alert" className="text-destructive text-sm">
          Unknown placeholder{unknown.length > 1 ? "s" : ""}: {unknown.map((k) => `{{${k}}}`).join(", ")}. Use the
          list above.
        </p>
      ) : null}

      {body.trim() ? (
        <div className="space-y-1.5">
          <p className="text-muted-foreground text-xs">
            Preview. Your sender details are filled in; candidate and role fields are filled per
            recipient when you send.
          </p>
          <div className="bg-muted/40 border-border rounded-md border p-3 text-sm">
            <p className="font-medium">{renderTemplatePreview(subject, previewValues)}</p>
            <p className="mt-2 whitespace-pre-wrap">{renderTemplatePreview(body, previewValues)}</p>
          </div>
        </div>
      ) : null}

      <div className="flex gap-2">
        <Button type="submit" loading={save.isPending} disabled={unknown.length > 0}>
          {template ? "Save changes" : "Save template"}
        </Button>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
