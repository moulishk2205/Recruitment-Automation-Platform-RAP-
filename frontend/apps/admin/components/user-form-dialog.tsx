"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useForm, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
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
import { FormField } from "@/components/shared/form-field";
import { adminKeys, adminUsersService } from "@/lib/api/services/admin.services";
import {
  createUserSchema,
  updateUserSchema,
  type AdminUser,
  type CreateUserValues,
  type UpdateUserValues,
} from "@/lib/api/contracts/admin";
import { ROLES, type Role } from "@/lib/rbac/permissions";
import { isApiError, toUserMessage } from "@/lib/api/errors";

const ALL_ROLES: readonly Role[] = [
  ROLES.RECRUITER,
  ROLES.RESOURCE_MANAGER,
  ROLES.ACCOUNT_MANAGER,
  ROLES.EMPLOYER,
  ROLES.CANDIDATE,
  ROLES.SUPPORT,
  ROLES.AUDITOR,
  ROLES.ADMIN,
  ROLES.SUPER_ADMIN,
];

/** Checkbox group for role selection — mirrors AssignRolesDto's min-1 rule. */
function RolePicker({
  value,
  onChange,
  error,
}: {
  value: readonly Role[];
  onChange: (roles: Role[]) => void;
  error?: string;
}) {
  return (
    <fieldset className="space-y-1.5">
      <legend className="text-sm leading-none font-medium">
        Roles <span className="text-destructive">*</span>
      </legend>
      <div className="grid grid-cols-2 gap-2 pt-1 sm:grid-cols-3">
        {ALL_ROLES.map((role) => {
          const checked = value.includes(role);
          return (
            <label key={role} className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="accent-primary size-4 cursor-pointer"
                checked={checked}
                onChange={(event) =>
                  onChange(
                    event.target.checked
                      ? [...value, role]
                      : value.filter((entry) => entry !== role),
                  )
                }
              />
              <span className="truncate">{role.replaceAll("_", " ")}</span>
            </label>
          );
        })}
      </div>
      {error ? <p className="text-destructive text-xs">{error}</p> : null}
    </fieldset>
  );
}

/** Create a platform user. Requires `user:manage`. */
export function CreateUserDialog({ trigger }: { trigger: ReactNode }) {
  const [open, setOpen] = useState(false);
  const queryClient = useQueryClient();

  const form = useForm<CreateUserValues>({
    // Input/output types diverge on the schema; see the recruiter dialogs.
    resolver: zodResolver(createUserSchema) as Resolver<CreateUserValues>,
    defaultValues: {
      email: "",
      password: "",
      firstName: "",
      lastName: "",
      roles: [ROLES.RECRUITER],
      jobTitle: "",
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    watch,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = form;

  const mutation = useMutation({
    mutationFn: (values: CreateUserValues) => adminUsersService.create(values),
    onSuccess: (created) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success("User created", { description: created.email });
      reset();
      setOpen(false);
    },
    onError: (error) => {
      if (isApiError(error) && error.issues?.length) {
        for (const issue of error.issues) {
          if (issue.field in form.getValues()) {
            setError(issue.field as keyof CreateUserValues, { message: issue.message });
          }
        }
      }
      toast.error("Could not create user", { description: toUserMessage(error) });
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
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent size="lg">
        <DialogHeader>
          <DialogTitle>New user</DialogTitle>
          <DialogDescription>
            Create an account and assign the roles that grant its permissions.
          </DialogDescription>
        </DialogHeader>

        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-5">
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
              <FormField id="email" label="Work email" required error={errors.email?.message}>
                <Input
                  id="email"
                  type="email"
                  invalid={Boolean(errors.email)}
                  {...register("email")}
                />
              </FormField>
              <FormField id="jobTitle" label="Job title">
                <Input id="jobTitle" placeholder="Senior Recruiter" {...register("jobTitle")} />
              </FormField>
              <FormField
                id="password"
                label="Temporary password"
                required
                error={errors.password?.message}
                hint="Minimum 12 characters — the platform policy"
                className="sm:col-span-2"
              >
                <Input
                  id="password"
                  type="text"
                  autoComplete="off"
                  invalid={Boolean(errors.password)}
                  {...register("password")}
                />
              </FormField>
            </div>

            <RolePicker
              value={watch("roles")}
              onChange={(roles) => setValue("roles", roles, { shouldValidate: true })}
              error={errors.roles?.message}
            />
          </DialogBody>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Creating…">
              Create user
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}

/** Edit profile fields. Requires `user:manage`. */
export function EditUserDialog({
  user,
  open,
  onOpenChange,
}: {
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();

  const form = useForm<UpdateUserValues>({
    resolver: zodResolver(updateUserSchema) as Resolver<UpdateUserValues>,
    defaultValues: { firstName: "", lastName: "", jobTitle: "", phone: "" },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = form;

  // Repopulate whenever a different user is opened.
  useEffect(() => {
    if (user) {
      reset({
        firstName: user.firstName,
        lastName: user.lastName,
        jobTitle: user.jobTitle ?? "",
        phone: user.phone ?? "",
      });
    }
  }, [user, reset]);

  const mutation = useMutation({
    mutationFn: (values: UpdateUserValues) => adminUsersService.update(user!.id, values),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success("User updated", { description: updated.email });
      onOpenChange(false);
    },
    onError: (error) => toast.error("Could not update user", { description: toUserMessage(error) }),
  });

  const busy = isSubmitting || mutation.isPending;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>{user?.email}</DialogDescription>
        </DialogHeader>
        <DialogForm onSubmit={handleSubmit((values) => mutation.mutate(values))} noValidate>
          <DialogBody className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField
                id="edit-firstName"
                label="First name"
                required
                error={errors.firstName?.message}
              >
                <Input
                  id="edit-firstName"
                  invalid={Boolean(errors.firstName)}
                  {...register("firstName")}
                />
              </FormField>
              <FormField
                id="edit-lastName"
                label="Last name"
                required
                error={errors.lastName?.message}
              >
                <Input
                  id="edit-lastName"
                  invalid={Boolean(errors.lastName)}
                  {...register("lastName")}
                />
              </FormField>
            </div>
            <FormField id="edit-jobTitle" label="Job title">
              <Input id="edit-jobTitle" {...register("jobTitle")} />
            </FormField>
            <FormField id="edit-phone" label="Phone">
              <Input id="edit-phone" type="tel" {...register("phone")} />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type="submit" loading={busy} loadingText="Saving…">
              Save changes
            </Button>
          </DialogFooter>
        </DialogForm>
      </DialogContent>
    </Dialog>
  );
}

/** Reassign roles. Requires `role:manage` — SUPER_ADMIN only. */
export function AssignRolesDialog({
  user,
  open,
  onOpenChange,
}: {
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const [roles, setRoles] = useState<Role[]>([]);

  useEffect(() => {
    if (user) setRoles([...user.roles]);
  }, [user]);

  const mutation = useMutation({
    mutationFn: () => adminUsersService.assignRoles(user!.id, { roles }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin", "users"] });
      toast.success("Roles updated", { description: user?.email });
      onOpenChange(false);
    },
    onError: (error) =>
      toast.error("Could not update roles", { description: toUserMessage(error) }),
  });

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="md">
        <DialogHeader>
          <DialogTitle>Assign roles</DialogTitle>
          <DialogDescription>
            {user?.email} — roles determine every permission this account holds.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <RolePicker
            value={roles}
            onChange={setRoles}
            error={roles.length === 0 ? "Assign at least one role" : undefined}
          />
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)} disabled={mutation.isPending}>
            Cancel
          </Button>
          <Button
            onClick={() => mutation.mutate()}
            loading={mutation.isPending}
            loadingText="Saving…"
            disabled={roles.length === 0}
          >
            Save roles
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export { adminKeys };
