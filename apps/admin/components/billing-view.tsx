"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, CreditCard, Send } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "@/components/shared/page-header";
import { DataTable, type DataColumn } from "@/components/shared/data-table";
import { Can } from "@/components/auth/can";
import { adminKeys, billingService } from "@/lib/api/services/admin.services";
import type { Invoice, Subscription } from "@/lib/api/contracts/admin";
import { PERMISSIONS } from "@/lib/rbac/permissions";
import { toUserMessage } from "@/lib/api/errors";

function money(amount: number | null | undefined, currency = "USD") {
  if (amount === null || amount === undefined) return "—";
  return `${currency} ${amount.toLocaleString()}`;
}

function invoiceVariant(status: string) {
  if (status === "PAID") return "success" as const;
  if (status === "VOID" || status === "VOIDED") return "neutral" as const;
  if (status === "OVERDUE") return "danger" as const;
  if (status === "SENT") return "primary" as const;
  return "warning" as const;
}

/** Send / pay / void, each mapped to its own backend action. */
function InvoiceActions({ invoice }: { invoice: Invoice }) {
  const queryClient = useQueryClient();

  // One mutation per action, declared at the top level of the component —
  // wrapping `useMutation` in a helper would break the Rules of Hooks.
  const onSuccess = (label: string) => () => {
    void queryClient.invalidateQueries({ queryKey: ["admin", "billing"] });
    toast.success(label);
  };
  const onError = (error: unknown) =>
    toast.error("Action failed", { description: toUserMessage(error) });

  const send = useMutation({
    mutationFn: () => billingService.sendInvoice(invoice.id),
    onSuccess: onSuccess("Invoice sent"),
    onError,
  });
  const pay = useMutation({
    mutationFn: () => billingService.payInvoice(invoice.id),
    onSuccess: onSuccess("Invoice marked paid"),
    onError,
  });
  const voidIt = useMutation({
    mutationFn: () => billingService.voidInvoice(invoice.id),
    onSuccess: onSuccess("Invoice voided"),
    onError,
  });

  const settled = invoice.status === "PAID" || invoice.status.startsWith("VOID");

  return (
    <div className="flex items-center justify-end gap-1">
      <Button
        variant="ghost"
        size="sm"
        loading={send.isPending}
        disabled={settled}
        onClick={() => send.mutate()}
      >
        <Send aria-hidden="true" />
        Send
      </Button>
      <Button
        variant="secondary"
        size="sm"
        loading={pay.isPending}
        disabled={settled}
        onClick={() => pay.mutate()}
      >
        Mark paid
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label="Void invoice"
        loading={voidIt.isPending}
        disabled={settled}
        onClick={() => voidIt.mutate()}
      >
        <Ban aria-hidden="true" />
      </Button>
    </div>
  );
}

export function AdminBillingView() {
  const invoices = useQuery({
    queryKey: adminKeys.invoices(),
    queryFn: () => billingService.listInvoices(),
  });
  const subscriptions = useQuery({
    queryKey: adminKeys.subscriptions(),
    queryFn: () => billingService.listSubscriptions(),
  });

  const invoiceColumns: readonly DataColumn<Invoice>[] = [
    {
      id: "number",
      header: "Invoice",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{row.number ?? row.id}</p>
          <p className="text-muted-foreground truncate text-xs">
            {row.clientName ?? row.organizationId ?? "—"}
          </p>
        </div>
      ),
    },
    {
      id: "amount",
      header: "Amount",
      cell: (row) => (
        <span className="tabular-nums">{money(row.total ?? row.amount, row.currency)}</span>
      ),
    },
    {
      id: "issued",
      header: "Issued",
      hideOnMobile: true,
      cell: (row) => <span className="text-muted-foreground">{row.issuedAt ?? "—"}</span>,
    },
    {
      id: "due",
      header: "Due",
      hideOnMobile: true,
      cell: (row) => <span className="text-muted-foreground">{row.dueAt ?? "—"}</span>,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => <Badge variant={invoiceVariant(row.status)}>{row.status}</Badge>,
    },
    {
      id: "actions",
      header: "",
      className: "text-right",
      cell: (row) => (
        <Can permission={PERMISSIONS.BILLING_MANAGE}>
          <InvoiceActions invoice={row} />
        </Can>
      ),
    },
  ];

  const subscriptionColumns: readonly DataColumn<Subscription>[] = [
    {
      id: "plan",
      header: "Plan",
      cell: (row) => (
        <div className="min-w-0">
          <p className="truncate font-medium">{row.plan ?? row.id}</p>
          <p className="text-muted-foreground truncate text-xs">{row.organizationId ?? "—"}</p>
        </div>
      ),
    },
    {
      id: "seats",
      header: "Seats",
      hideOnMobile: true,
      cell: (row) => <span className="tabular-nums">{row.seats ?? "—"}</span>,
    },
    {
      id: "renews",
      header: "Renews",
      hideOnMobile: true,
      cell: (row) => <span className="text-muted-foreground">{row.currentPeriodEnd ?? "—"}</span>,
    },
    {
      id: "status",
      header: "Status",
      cell: (row) => (
        <Badge variant={row.status === "ACTIVE" ? "success" : "neutral"}>{row.status}</Badge>
      ),
    },
  ];

  const outstanding = (invoices.data ?? []).filter(
    (i) => i.status !== "PAID" && !i.status.startsWith("VOID"),
  );

  return (
    <>
      <PageHeader title="Billing" description="Invoices and subscriptions across the platform." />

      <div className="space-y-4">
        {invoices.isSuccess ? (
          <div className="grid gap-4 sm:grid-cols-3">
            <Card>
              <CardContent className="space-y-1 p-5">
                <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Invoices
                </p>
                <p className="font-heading text-2xl font-bold tabular-nums">
                  {invoices.data.length}
                </p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1 p-5">
                <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Outstanding
                </p>
                <p className="font-heading text-2xl font-bold tabular-nums">{outstanding.length}</p>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="space-y-1 p-5">
                <p className="text-muted-foreground text-xs font-medium tracking-wide uppercase">
                  Subscriptions
                </p>
                <p className="font-heading text-2xl font-bold tabular-nums">
                  {subscriptions.data?.length ?? "—"}
                </p>
              </CardContent>
            </Card>
          </div>
        ) : null}

        <Tabs defaultValue="invoices">
          <TabsList>
            <TabsTrigger value="invoices">
              <CreditCard className="mr-1.5 inline size-4" aria-hidden="true" />
              Invoices
            </TabsTrigger>
            <TabsTrigger value="subscriptions">Subscriptions</TabsTrigger>
          </TabsList>

          <TabsContent value="invoices">
            <DataTable
              columns={invoiceColumns}
              query={invoices}
              resource="Invoices"
              endpoint="GET /admin/billing/invoices"
              rowKey={(row) => row.id}
              emptyTitle="No invoices yet"
            />
          </TabsContent>

          <TabsContent value="subscriptions">
            <DataTable
              columns={subscriptionColumns}
              query={subscriptions}
              resource="Subscriptions"
              endpoint="GET /admin/billing/subscriptions"
              rowKey={(row) => row.id}
              emptyTitle="No subscriptions yet"
            />
          </TabsContent>
        </Tabs>
      </div>
    </>
  );
}
