"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, LockKeyhole, ShieldCheck } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { ApiError } from "@/lib/api/errors";
import type { RdbPass } from "@/lib/api/contracts/admin";
import { adminKeys, submissionHistoryService } from "@/lib/api/services/admin.services";

/*
 * The pass lives only in this tab's memory: not in localStorage, not in a
 * cookie. Reloading the page, closing the tab or 30 minutes passing all lock
 * the RDB again. Kept at module level so moving between admin pages inside the
 * app does not force a re-entry.
 */
let memoryPass: RdbPass | null = null;

function isLive(pass: RdbPass | null): pass is RdbPass {
  return pass !== null && new Date(pass.expiresAt).getTime() > Date.now() + 5_000;
}

export interface RdbSession {
  pass: RdbPass;
  /** Forget the pass and show the lock screen again. */
  lock: () => void;
}

function unlockErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "RDB_PASSCODE_INVALID") return "That passcode is not correct. Check it and try again.";
    if (error.code === "RDB_NOT_CONFIGURED") return "No RDB passcode has been set up yet. Ask the owner to set one.";
    if (error.kind === "rate_limited") return "Too many tries. Wait one minute, then try again.";
    if (error.kind === "forbidden") return "Your account is not allowed to open the Requirement Database.";
  }
  return "Could not reach the server. Check your connection and try again.";
}

function LockCard({ children }: { children: ReactNode }) {
  return (
    <div className="flex justify-center py-10">
      <div className="bg-card border-border w-full max-w-md rounded-[var(--radius-xl)] border p-8 shadow-[var(--shadow-sm)]">
        {children}
      </div>
    </div>
  );
}

function LockIcon() {
  return (
    <div className="bg-primary/10 text-primary mx-auto mb-4 flex size-14 items-center justify-center rounded-full">
      <LockKeyhole className="size-6" aria-hidden="true" />
    </div>
  );
}

function UnlockForm({ unlockMinutes, onUnlocked }: { unlockMinutes: number; onUnlocked: (p: RdbPass) => void }) {
  const [passcode, setPasscode] = useState("");
  const [show, setShow] = useState(false);
  const unlock = useMutation({
    mutationFn: (code: string) => submissionHistoryService.unlock(code),
    onSuccess: (pass) => {
      setPasscode("");
      onUnlocked(pass);
    },
    onError: () => setPasscode(""),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (passcode && !unlock.isPending) unlock.mutate(passcode);
  };

  return (
    <LockCard>
      <LockIcon />
      <h2 className="font-heading text-center text-xl font-semibold">Requirement Database is locked</h2>
      <p className="text-muted-foreground mt-1.5 text-center text-sm">
        It holds client and consultant details, so it has its own passcode on top of your sign-in.
      </p>

      <form onSubmit={submit} className="mt-6 space-y-3">
        <label htmlFor="rdb-passcode" className="text-sm font-medium">
          RDB passcode
        </label>
        <div className="relative">
          <Input
            id="rdb-passcode"
            type={show ? "text" : "password"}
            autoComplete="off"
            autoFocus
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            invalid={unlock.isError}
            aria-describedby={unlock.isError ? "rdb-passcode-error" : undefined}
            className="pr-10"
          />
          <button
            type="button"
            onClick={() => setShow((s) => !s)}
            className="text-muted-foreground hover:text-foreground focus-visible:outline-ring absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 focus-visible:outline-2"
            aria-label={show ? "Hide passcode" : "Show passcode"}
          >
            {show ? <EyeOff className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
          </button>
        </div>
        {unlock.isError ? (
          <p id="rdb-passcode-error" role="alert" className="text-destructive text-sm">
            {unlockErrorMessage(unlock.error)}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={!passcode || unlock.isPending}>
          {unlock.isPending ? <Spinner className="size-4" /> : <ShieldCheck aria-hidden="true" />}
          Unlock
        </Button>
      </form>

      <p className="type-caption mt-5 text-center">
        Stays open for {unlockMinutes} minutes, then locks itself. Every unlock is recorded in the audit log.
      </p>
    </LockCard>
  );
}

/**
 * Shows the lock screen until the user enters the RDB passcode, then renders
 * `children` with the pass. The server checks the pass on every request; this
 * component only decides what to show.
 */
export function RdbGate({ children }: { children: (session: RdbSession) => ReactNode }) {
  const queryClient = useQueryClient();
  const [pass, setPass] = useState<RdbPass | null>(() => (isLive(memoryPass) ? memoryPass : null));

  const status = useQuery({
    queryKey: adminKeys.rdbStatus(),
    queryFn: () => submissionHistoryService.status(),
    staleTime: 60_000,
  });

  const lock = useCallback(() => {
    memoryPass = null;
    setPass(null);
    // Drop the records from the cache too, so nothing lingers once locked.
    queryClient.removeQueries({ queryKey: adminKeys.submissionHistory() });
  }, [queryClient]);

  // Lock exactly when the pass expires.
  useEffect(() => {
    if (!pass) return;
    const ms = new Date(pass.expiresAt).getTime() - Date.now();
    const timer = window.setTimeout(lock, Math.max(0, ms));
    return () => window.clearTimeout(timer);
  }, [pass, lock]);

  if (status.isPending) {
    return (
      <LockCard>
        <div className="flex justify-center py-6">
          <Spinner className="size-6" />
        </div>
      </LockCard>
    );
  }

  if (status.isError) {
    return (
      <LockCard>
        <LockIcon />
        <h2 className="font-heading text-center text-xl font-semibold">Requirement Database is locked</h2>
        <p className="text-muted-foreground mt-1.5 text-center text-sm">
          Could not check the lock. Reload the page to try again.
        </p>
      </LockCard>
    );
  }

  if (!status.data.configured) {
    return (
      <LockCard>
        <LockIcon />
        <h2 className="font-heading text-center text-xl font-semibold">Requirement Database is locked</h2>
        <p className="text-muted-foreground mt-1.5 text-center text-sm">
          No RDB passcode has been set up yet, so it stays locked for everyone. The owner sets one on the
          server with <code className="font-mono text-xs">scripts/set-rdb-passcode.js</code>.
        </p>
      </LockCard>
    );
  }

  if (!isLive(pass)) {
    return (
      <UnlockForm
        unlockMinutes={status.data.unlockMinutes}
        onUnlocked={(p) => {
          memoryPass = p;
          setPass(p);
        }}
      />
    );
  }

  return <>{children({ pass, lock })}</>;
}
